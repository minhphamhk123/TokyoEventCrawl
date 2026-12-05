import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { initializeApp, applicationDefault, getApps } from 'firebase-admin/app';
import { getDatabase } from 'firebase-admin/database';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load server/.env regardless of the current working directory
dotenv.config({ path: path.join(__dirname, '.env') });

// Resolve relative GOOGLE_APPLICATION_CREDENTIALS against server/ directory if needed
if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
  const credPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (!path.isAbsolute(credPath) && !fs.existsSync(credPath)) {
    const resolvedFromServer = path.resolve(__dirname, credPath);
    if (fs.existsSync(resolvedFromServer)) {
      process.env.GOOGLE_APPLICATION_CREDENTIALS = resolvedFromServer;
    }
  }
}

const databaseURL = process.env.FIREBASE_DATABASE_URL;
if (!databaseURL) {
  throw new Error(
    'FIREBASE_DATABASE_URL is required (e.g. https://<project>-default-rtdb.<region>.firebasedatabase.app/).'
  );
}

if (getApps().length === 0) {
  initializeApp({
    credential: applicationDefault(),
    databaseURL
  });
}

export const rtdb = getDatabase();

function stripUndefined(obj) {
  const cleaned = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

function matchesQuery(doc, query) {
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      if (
        !Array.isArray(doc[key]) ||
        doc[key].length !== value.length ||
        !doc[key].every((v, i) => v === value[i])
      ) {
        return false;
      }
    } else if (doc[key] !== value) {
      return false;
    }
  }
  return true;
}

class RealtimeCollection {
  constructor(name, defaults = {}) {
    this.name = name;
    this.defaults = defaults;
    this.ref = rtdb.ref(name);
  }

  _normalize(id, data) {
    return {
      ...this.defaults,
      ...data,
      id: data?.id || id
    };
  }

  async _getAllDocs() {
    const snapshot = await this.ref.once('value');
    const val = snapshot.val();
    if (!val || typeof val !== 'object') return [];
    return Object.entries(val).map(([key, item]) => this._normalize(key, item));
  }

  async find(query = {}) {
    if (query.id !== undefined) {
      const id = String(query.id);
      const snap = await this.ref.child(id).once('value');
      if (!snap.exists()) return [];
      const doc = this._normalize(id, snap.val());
      return matchesQuery(doc, query) ? [doc] : [];
    }

    const docs = await this._getAllDocs();
    return docs.filter((doc) => matchesQuery(doc, query));
  }

  async findOne(query = {}) {
    if (query.id !== undefined) {
      const id = String(query.id);
      const snap = await this.ref.child(id).once('value');
      if (!snap.exists()) return null;
      const doc = this._normalize(id, snap.val());
      return matchesQuery(doc, query) ? doc : null;
    }

    const docs = await this._getAllDocs();
    return docs.find((doc) => matchesQuery(doc, query)) || null;
  }

  async insert(doc) {
    const id = doc.id
      ? String(doc.id)
      : Date.now().toString() + Math.random().toString(36).substring(2, 7);

    const newDoc = stripUndefined({
      ...this.defaults,
      createdAt: doc.createdAt || new Date().toISOString(),
      ...doc,
      id
    });

    await this.ref.child(id).set(newDoc);
    return newDoc;
  }

  async update(query = {}, updateData = {}) {
    const payload = stripUndefined({
      ...updateData,
      updatedAt: new Date().toISOString()
    });
    delete payload.id;

    const queryKeys = Object.keys(query).filter((k) => query[k] !== undefined);

    if (query.id !== undefined && queryKeys.length === 1) {
      const id = String(query.id);
      const childRef = this.ref.child(id);
      const snap = await childRef.once('value');
      if (!snap.exists()) return 0;
      await childRef.update(payload);
      return 1;
    }

    const docs = await this._getAllDocs();
    const matched = docs.filter((doc) => matchesQuery(doc, query));
    if (matched.length === 0) return 0;

    const multiUpdate = {};
    for (const doc of matched) {
      for (const [k, v] of Object.entries(payload)) {
        multiUpdate[`${doc.id}/${k}`] = v;
      }
    }
    await this.ref.update(multiUpdate);
    return matched.length;
  }

  async delete(query = {}) {
    const queryKeys = Object.keys(query).filter((k) => query[k] !== undefined);

    if (query.id !== undefined && queryKeys.length === 1) {
      const id = String(query.id);
      const childRef = this.ref.child(id);
      const snap = await childRef.once('value');
      if (!snap.exists()) return 0;
      await childRef.remove();
      return 1;
    }

    const docs = await this._getAllDocs();
    const matched = docs.filter((doc) => matchesQuery(doc, query));
    if (matched.length === 0) return 0;

    const multiDelete = {};
    for (const doc of matched) {
      multiDelete[doc.id] = null;
    }
    await this.ref.update(multiDelete);
    return matched.length;
  }

  async deleteByIds(ids = []) {
    if (!Array.isArray(ids) || ids.length === 0) return 0;
    const multiDelete = {};
    for (const id of ids) {
      if (id !== undefined && id !== null && String(id) !== '') {
        multiDelete[String(id)] = null;
      }
    }
    const keys = Object.keys(multiDelete);
    if (keys.length === 0) return 0;
    await this.ref.update(multiDelete);
    return keys.length;
  }

  async bulkUpdateTags(ids = [], action = '') {
    if (!Array.isArray(ids) || ids.length === 0) {
      return { updatedCount: 0, updatedTagsById: {} };
    }

    const idSet = new Set(ids.map((id) => String(id)).filter(Boolean));
    const docs = await this._getAllDocs();
    const nowIso = new Date().toISOString();
    const multiUpdate = {};
    const updatedTagsById = {};
    let updatedCount = 0;

    for (const doc of docs) {
      if (!idSet.has(String(doc.id))) continue;
      let tags = Array.isArray(doc.statusTags) ? [...doc.statusTags] : [];

      switch (action) {
        case 'mark_read':
          if (!tags.includes('read')) tags.push('read');
          tags = tags.filter((t) => t !== 'ignored');
          break;
        case 'mark_unread':
          tags = tags.filter((t) => t !== 'read' && t !== 'ignored');
          break;
        case 'mark_ignored':
          if (!tags.includes('ignored')) tags.push('ignored');
          break;
        case 'unmark_ignored':
          tags = tags.filter((t) => t !== 'ignored');
          break;
        default:
          throw new Error(`Unsupported bulk tag action: ${action}`);
      }

      multiUpdate[`${doc.id}/statusTags`] = tags;
      multiUpdate[`${doc.id}/updatedAt`] = nowIso;
      updatedTagsById[doc.id] = tags;
      updatedCount++;
    }

    if (updatedCount > 0) {
      await this.ref.update(multiUpdate);
    }

    return { updatedCount, updatedTagsById };
  }
}

export const db = {
  settings: new RealtimeCollection('settings', { contentType: 'post' }),
  posts: new RealtimeCollection('posts', { statusTags: [] }),
  events: new RealtimeCollection('events', { statusTags: [], startDate: '', endDate: '' })
};
