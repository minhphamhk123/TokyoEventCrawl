import { useState, useEffect } from 'react'
import './App.css'
import Navbar from './components/Navbar'
import EventsDashboard from './components/EventsDashboard'
import SettingsManager from './components/SettingsManager'
import ItemFormModal from './components/ItemFormModal'

const API_BASE = (import.meta.env.VITE_API_BASE || '/api').replace(/\/+$/, '')

function App() {
  // Navigation Routing Tab
  const [activeTab, setActiveTab] = useState('events') // 'events' | 'settings'

  // DB States
  const [settings, setSettings] = useState([])
  const [events, setEvents] = useState([])
  const [posts, setPosts] = useState([])

  // Selected configuration state (null = new configuration)
  const [selectedSettingId, setSelectedSettingId] = useState(null)

  // Form Fields
  const [contentType, setContentType] = useState('post') // 'post' | 'event'
  const [configName, setConfigName] = useState('Sự kiện Tokyo Mới')
  const [url, setUrl] = useState('https://events.example.com')
  const [itemSelector, setItemSelector] = useState('')
  const [itemSelectorType, setItemSelectorType] = useState('css')
  const [titleSelector, setTitleSelector] = useState('')
  const [titleSelectorType, setTitleSelectorType] = useState('css')
  const [imageSelector, setImageSelector] = useState('')
  const [imageSelectorType, setImageSelectorType] = useState('css')
  const [descriptionSelector, setDescriptionSelector] = useState('')
  const [descriptionSelectorType, setDescriptionSelectorType] = useState('css')
  const [startDateSelector, setStartDateSelector] = useState('')
  const [startDateSelectorType, setStartDateSelectorType] = useState('css')
  const [endDateSelector, setEndDateSelector] = useState('')
  const [endDateSelectorType, setEndDateSelectorType] = useState('css')

  // Crawler Advanced Options
  const [autoScroll, setAutoScroll] = useState(true)
  const [maxScrollHeight, setMaxScrollHeight] = useState(5000)
  const [waitAfterScroll, setWaitAfterScroll] = useState(2000)
  const [autoCrawlEnabled, setAutoCrawlEnabled] = useState(false)

  // UI Status
  const [loading, setLoading] = useState(false)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [error, setError] = useState('')
  const [successMsg, setSuccessMsg] = useState('')
  const [previewItem, setPreviewItem] = useState(null)
  const [previewContentType, setPreviewContentType] = useState('post')

  // Modal state for creating/editing a Post or Event
  const [modalState, setModalState] = useState(null) // { type: 'post' | 'event', item: object | null } | null
  const [modalSaving, setModalSaving] = useState(false)
  const [bulkBusy, setBulkBusy] = useState(false)
  const [queueStatus, setQueueStatus] = useState(null)
  const [syncingNext, setSyncingNext] = useState(false)

  // Filter Tag state
  const [activeFilter, setActiveFilter] = useState('unread')

  const fetchSettings = async () => {
    try {
      const res = await fetch(`${API_BASE}/settings`)
      const data = await res.json()
      if (res.ok) setSettings(data)
    } catch (err) {
      console.error('Error fetching settings:', err)
    }
  }

  const fetchEvents = async () => {
    try {
      const res = await fetch(`${API_BASE}/events`)
      const data = await res.json()
      if (res.ok) setEvents(data)
    } catch (err) {
      console.error('Error fetching events:', err)
    }
  }

  const fetchPosts = async () => {
    try {
      const res = await fetch(`${API_BASE}/posts`)
      const data = await res.json()
      if (res.ok) setPosts(data)
    } catch (err) {
      console.error('Error fetching posts:', err)
    }
  }

  useEffect(() => {
    let active = true
    const loadInitialData = async () => {
      try {
        const [settingsRes, eventsRes, postsRes] = await Promise.all([
          fetch(`${API_BASE}/settings`),
          fetch(`${API_BASE}/events`),
          fetch(`${API_BASE}/posts`)
        ])

        if (!active) return

        if (settingsRes.ok) {
          const settingsData = await settingsRes.json()
          if (active) setSettings(settingsData)
        }
        if (eventsRes.ok) {
          const eventsData = await eventsRes.json()
          if (active) setEvents(eventsData)
        }
        if (postsRes.ok) {
          const postsData = await postsRes.json()
          if (active) setPosts(postsData)
        } else if (postsRes.status === 404) {
          setError(
            'Backend chưa có endpoint /api/posts (đang chạy phiên bản cũ). Hãy redeploy server Cloud Run lên bản code mới nhất!'
          )
        }
      } catch (err) {
        console.error('Error loading initial data:', err)
      }
    }
    loadInitialData()
    return () => {
      active = false
    }
  }, [])

  const fetchQueueStatus = async () => {
    try {
      const res = await fetch(`${API_BASE}/queue/status`)
      if (res.ok) {
        const data = await res.json()
        setQueueStatus(data)
      }
    } catch {
      // Ignore transient network errors during background polling
    }
  }

  const isQueueActive = Boolean(queueStatus?.running || (queueStatus?.pendingCount || 0) > 0)

  useEffect(() => {
    let active = true
    const shouldPoll = activeTab === 'settings' || loading || previewLoading || isQueueActive || syncingNext
    if (!shouldPoll) return undefined

    const poll = async () => {
      try {
        const res = await fetch(`${API_BASE}/queue/status`)
        if (res.ok && active) {
          const data = await res.json()
          setQueueStatus(data)
        }
      } catch {
        // Ignore transient polling errors
      }
    }

    poll()
    const timer = setInterval(poll, 3500)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [activeTab, loading, previewLoading, isQueueActive, syncingNext])

  const handleSyncNextSetting = async () => {
    setSyncingNext(true)
    setError('')
    setSuccessMsg('')
    try {
      const res = await fetch(`${API_BASE}/scheduler/next`, { method: 'POST' })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Không thể chạy sync tiếp theo.')

      if (data.queue) setQueueStatus(data.queue)
      if (!data.processed) {
        setSuccessMsg('Tất cả cấu hình bật auto-crawl hôm nay đều đã được đồng bộ xong!')
      } else if (data.processed.status === 'success') {
        setSuccessMsg(
          `Đã sync tuần tự "${data.processed.name}": thêm ${data.processed.savedCount ?? 0} mục mới (còn ${data.remaining} nguồn chờ hôm nay).`
        )
        await Promise.all([fetchSettings(), fetchEvents(), fetchPosts()])
      } else {
        setError(`Sync "${data.processed.name}" lỗi: ${data.processed.error}`)
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setSyncingNext(false)
      fetchQueueStatus()
    }
  }

  // Load a saved setting into the form
  const handleSelectSetting = (setting) => {
    setSelectedSettingId(setting.id)
    setContentType(setting.contentType === 'event' ? 'event' : 'post')
    setConfigName(setting.name || 'Cấu hình cào')
    setUrl(setting.url)
    setItemSelector(setting.itemSelector || '')
    setItemSelectorType(setting.itemSelectorType || 'css')
    setTitleSelector(setting.titleSelector || '')
    setTitleSelectorType(setting.titleSelectorType || 'css')
    setImageSelector(setting.imageSelector || '')
    setImageSelectorType(setting.imageSelectorType || 'css')
    setDescriptionSelector(setting.descriptionSelector || '')
    setDescriptionSelectorType(setting.descriptionSelectorType || 'css')
    setStartDateSelector(setting.startDateSelector || '')
    setStartDateSelectorType(setting.startDateSelectorType || 'css')
    setEndDateSelector(setting.endDateSelector || '')
    setEndDateSelectorType(setting.endDateSelectorType || 'css')
    setAutoScroll(setting.autoScroll !== undefined ? setting.autoScroll : true)
    setMaxScrollHeight(setting.maxScrollHeight || 5000)
    setWaitAfterScroll(setting.waitAfterScroll || 2000)
    setAutoCrawlEnabled(setting.autoCrawlEnabled !== undefined ? setting.autoCrawlEnabled : false)
    setPreviewItem(null)
    setError('')
    setSuccessMsg('')
  }

  // Clear form to create a new setting
  const handleNewSetting = () => {
    setSelectedSettingId(null)
    setContentType('post')
    setConfigName('Cấu hình Mới')
    setUrl('https://')
    setItemSelector('')
    setItemSelectorType('css')
    setTitleSelector('')
    setTitleSelectorType('css')
    setImageSelector('')
    setImageSelectorType('css')
    setDescriptionSelector('')
    setDescriptionSelectorType('css')
    setStartDateSelector('')
    setStartDateSelectorType('css')
    setEndDateSelector('')
    setEndDateSelectorType('css')
    setAutoScroll(true)
    setMaxScrollHeight(5000)
    setWaitAfterScroll(2000)
    setAutoCrawlEnabled(false)
    setPreviewItem(null)
    setError('')
    setSuccessMsg('')
  }

  // Preview only 1 card, without scrolling
  const handlePreview = async () => {
    setPreviewLoading(true)
    setError('')
    setSuccessMsg('')
    setPreviewItem(null)

    try {
      const res = await fetch(`${API_BASE}/crawl/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contentType,
          url,
          itemSelector,
          itemSelectorType,
          titleSelector,
          titleSelectorType,
          imageSelector,
          imageSelectorType,
          descriptionSelector,
          descriptionSelectorType,
          startDateSelector,
          startDateSelectorType,
          endDateSelector,
          endDateSelectorType,
          autoScroll: false,
          waitAfterScroll
        })
      })

      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to generate preview')

      if (data.items && data.items.length > 0) {
        setPreviewItem(data.items[0])
        setPreviewContentType(data.contentType || contentType)
      } else {
        throw new Error('Không tìm thấy card nào với selector hiện tại. Hãy kiểm tra lại!')
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setPreviewLoading(false)
    }
  }

  // Save config AND perform full crawl (forceCreateNew = true always inserts a new DB record)
  const handleSaveAndCrawl = async (e, { forceCreateNew = false } = {}) => {
    if (e?.preventDefault) e.preventDefault()
    setLoading(true)
    setError('')
    setSuccessMsg('')

    const targetId = forceCreateNew ? undefined : selectedSettingId || undefined

    try {
      const saveRes = await fetch(`${API_BASE}/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: targetId,
          contentType,
          name: configName,
          url,
          itemSelector,
          itemSelectorType,
          titleSelector,
          titleSelectorType,
          imageSelector,
          imageSelectorType,
          descriptionSelector,
          descriptionSelectorType,
          startDateSelector,
          startDateSelectorType,
          endDateSelector,
          endDateSelectorType,
          autoScroll,
          maxScrollHeight: Number(maxScrollHeight) || 5000,
          waitAfterScroll: Number(waitAfterScroll) || 2000,
          autoCrawlEnabled
        })
      })

      const savedConfig = await saveRes.json()
      if (!saveRes.ok) throw new Error(savedConfig.error || 'Failed to save configuration settings')

      setSelectedSettingId(savedConfig.id)
      await fetchSettings()

      setSuccessMsg(
        `${targetId ? 'Đã cập nhật' : 'Đã tạo mới'} cấu hình (${
          contentType === 'event' ? 'Sự kiện' : 'Bài viết'
        })! Đang tiến hành crawl...`
      )
      const crawlRes = await fetch(`${API_BASE}/settings/${savedConfig.id}/crawl`, {
        method: 'POST'
      })

      const crawlData = await crawlRes.json()
      if (!crawlRes.ok) throw new Error(crawlData.error || 'Failed to execute crawler')

      const extraNotes = []
      if (crawlData.skippedDuplicates > 0) extraNotes.push(`bỏ qua ${crawlData.skippedDuplicates} trùng lặp`)
      if (crawlData.skippedExpired > 0) extraNotes.push(`loại ${crawlData.skippedExpired} sự kiện hết hạn`)
      const noteText = extraNotes.length > 0 ? ` (${extraNotes.join(', ')})` : ''

      setSuccessMsg(
        `Crawl hoàn tất! Đã thêm ${crawlData.savedCount ?? 0} ${
          contentType === 'event' ? 'sự kiện' : 'bài viết'
        } mới${noteText}.`
      )

      if (Array.isArray(crawlData.events)) setEvents(crawlData.events)
      else fetchEvents()

      if (Array.isArray(crawlData.posts)) setPosts(crawlData.posts)
      else fetchPosts()
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  // Delete Setting
  const handleDeleteSetting = async (id, e) => {
    e.stopPropagation()
    if (
      !window.confirm(
        'Bạn có chắc muốn xóa cấu hình này? Toàn bộ bài viết / sự kiện thuộc cấu hình này cũng sẽ bị xóa.'
      )
    )
      return

    try {
      const res = await fetch(`${API_BASE}/settings/${id}`, { method: 'DELETE' })
      if (res.ok) {
        if (selectedSettingId === id) {
          handleNewSetting()
        }
        fetchSettings()
        fetchEvents()
        fetchPosts()
        setSuccessMsg('Xóa cấu hình thành công.')
      } else {
        const data = await res.json()
        throw new Error(data.error || 'Failed to delete setting')
      }
    } catch (err) {
      setError(err.message)
    }
  }

  // Toggle Tag Status for either Post or Event
  const handleToggleTag = async (type, item, tag) => {
    let newTags = [...(item.statusTags || [])]
    if (newTags.includes(tag)) {
      newTags = newTags.filter((t) => t !== tag)
    } else {
      newTags.push(tag)
    }

    const endpoint = type === 'event' ? 'events' : 'posts'
    try {
      const res = await fetch(`${API_BASE}/${endpoint}/${item.id}/tags`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ statusTags: newTags })
      })
      if (res.ok) {
        if (type === 'event') {
          setEvents((prev) =>
            prev.map((ev) => (ev.id === item.id ? { ...ev, statusTags: newTags } : ev))
          )
        } else {
          setPosts((prev) =>
            prev.map((p) => (p.id === item.id ? { ...p, statusTags: newTags } : p))
          )
        }
      }
    } catch (err) {
      console.error(`Failed to update ${type} tag:`, err)
    }
  }

  // Delete Post or Event Permanently
  const handleDeleteItem = async (type, id) => {
    const label = type === 'event' ? 'sự kiện' : 'bài viết'
    if (!window.confirm(`Bạn có chắc chắn muốn xóa ${label} này khỏi DB?`)) return

    const endpoint = type === 'event' ? 'events' : 'posts'
    try {
      const res = await fetch(`${API_BASE}/${endpoint}/${id}`, { method: 'DELETE' })
      if (res.ok) {
        if (type === 'event') {
          setEvents((prev) => prev.filter((ev) => ev.id !== id))
        } else {
          setPosts((prev) => prev.filter((p) => p.id !== id))
        }
      }
    } catch (err) {
      console.error(`Failed to delete ${type}:`, err)
    }
  }

  // Bulk update tags for Posts or Events
  const handleBulkTags = async (type, ids, action) => {
    if (!ids || ids.length === 0) return false
    setBulkBusy(true)
    setError('')
    setSuccessMsg('')
    const endpoint = type === 'event' ? 'events' : 'posts'
    const label = type === 'event' ? 'sự kiện' : 'bài viết'
    const actionLabels = {
      mark_read: 'đánh dấu đã xem',
      mark_unread: 'đánh dấu chưa xem',
      mark_ignored: 'đánh dấu không quan tâm',
      unmark_ignored: 'bỏ ẩn'
    }

    try {
      const res = await fetch(`${API_BASE}/${endpoint}/bulk-tags`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, action })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Không thể cập nhật hàng loạt.')

      const updatedMap = data.updatedTagsById || {}
      if (type === 'event') {
        setEvents((prev) =>
          prev.map((ev) => (updatedMap[ev.id] ? { ...ev, statusTags: updatedMap[ev.id] } : ev))
        )
      } else {
        setPosts((prev) =>
          prev.map((p) => (updatedMap[p.id] ? { ...p, statusTags: updatedMap[p.id] } : p))
        )
      }

      setSuccessMsg(
        `Đã ${actionLabels[action] || 'cập nhật'} ${data.updatedCount ?? ids.length} ${label}.`
      )
      return true
    } catch (err) {
      setError(err.message)
      return false
    } finally {
      setBulkBusy(false)
    }
  }

  // Bulk delete Posts or Events
  const handleBulkDelete = async (type, ids) => {
    if (!ids || ids.length === 0) return false
    const label = type === 'event' ? 'sự kiện' : 'bài viết'
    if (!window.confirm(`Bạn có chắc chắn muốn xóa ${ids.length} ${label} đã chọn khỏi DB?`)) {
      return false
    }

    setBulkBusy(true)
    setError('')
    setSuccessMsg('')
    const endpoint = type === 'event' ? 'events' : 'posts'

    try {
      const res = await fetch(`${API_BASE}/${endpoint}/bulk-delete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Không thể xóa hàng loạt.')

      const deletedSet = new Set(ids)
      if (type === 'event') {
        setEvents((prev) => prev.filter((ev) => !deletedSet.has(ev.id)))
      } else {
        setPosts((prev) => prev.filter((p) => !deletedSet.has(p.id)))
      }

      setSuccessMsg(`Đã xóa ${data.deletedCount ?? ids.length} ${label} khỏi database.`)
      return true
    } catch (err) {
      setError(err.message)
      return false
    } finally {
      setBulkBusy(false)
    }
  }

  // Create or Edit Post / Event via Modal
  const handleSaveItemModal = async (type, payload, existingId) => {
    setModalSaving(true)
    setError('')
    setSuccessMsg('')

    const endpoint = type === 'event' ? 'events' : 'posts'
    const urlPath = existingId ? `${API_BASE}/${endpoint}/${existingId}` : `${API_BASE}/${endpoint}`
    const method = existingId ? 'PUT' : 'POST'

    try {
      const res = await fetch(urlPath, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      })
      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.error || 'Không thể lưu dữ liệu.')
      }

      if (type === 'event') {
        await fetchEvents()
      } else {
        await fetchPosts()
      }

      setModalState(null)
      setSuccessMsg(
        existingId
          ? `Đã cập nhật ${type === 'event' ? 'sự kiện' : 'bài viết'} thành công.`
          : `Đã thêm ${type === 'event' ? 'sự kiện' : 'bài viết'} mới thành công.`
      )
    } finally {
      setModalSaving(false)
    }
  }

  // Toggle Auto Crawl directly from list
  const handleToggleSettingScheduler = async (setting, e) => {
    e.stopPropagation()
    const updatedStatus = !setting.autoCrawlEnabled
    try {
      const res = await fetch(`${API_BASE}/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...setting,
          autoCrawlEnabled: updatedStatus
        })
      })
      if (res.ok) {
        fetchSettings()
      }
    } catch (err) {
      console.error('Failed to toggle auto crawl scheduler:', err)
    }
  }

  return (
    <div className="app-shell">
      <Navbar activeTab={activeTab} setActiveTab={setActiveTab} />

      {isQueueActive && (
        <div className="queue-live-banner">
          <span className="queue-spinner" />
          <span className="queue-live-text">
            <b>Hàng đợi tuần tự (1 Chromium):</b>{' '}
            {queueStatus?.running
              ? `Đang cào "${queueStatus.running.name}"`
              : 'Đang chuẩn bị job tiếp theo'}
            {queueStatus?.pendingCount > 0 ? ` · ${queueStatus.pendingCount} nguồn đang chờ` : ''}
          </span>
        </div>
      )}

      {error && <p className="error" style={{ marginBottom: '16px' }}>{error}</p>}
      {successMsg && <p className="success" style={{ marginBottom: '16px' }}>{successMsg}</p>}

      {activeTab === 'events' ? (
        <EventsDashboard
          events={events}
          posts={posts}
          activeFilter={activeFilter}
          setActiveFilter={setActiveFilter}
          handleToggleTag={handleToggleTag}
          handleDeleteItem={handleDeleteItem}
          handleBulkTags={handleBulkTags}
          handleBulkDelete={handleBulkDelete}
          bulkBusy={bulkBusy}
          onOpenCreateModal={(type) => setModalState({ type, item: null })}
          onOpenEditModal={(type, item) => setModalState({ type, item })}
        />
      ) : (
        <SettingsManager
          settings={settings}
          selectedSettingId={selectedSettingId}
          handleSelectSetting={handleSelectSetting}
          handleNewSetting={handleNewSetting}
          handleDeleteSetting={handleDeleteSetting}
          handleToggleSettingScheduler={handleToggleSettingScheduler}

          contentType={contentType}
          setContentType={setContentType}
          configName={configName}
          setConfigName={setConfigName}
          url={url}
          setUrl={setUrl}
          itemSelector={itemSelector}
          setItemSelector={setItemSelector}
          itemSelectorType={itemSelectorType}
          setItemSelectorType={setItemSelectorType}
          titleSelector={titleSelector}
          setTitleSelector={setTitleSelector}
          titleSelectorType={titleSelectorType}
          setTitleSelectorType={setTitleSelectorType}
          imageSelector={imageSelector}
          setImageSelector={setImageSelector}
          imageSelectorType={imageSelectorType}
          setImageSelectorType={setImageSelectorType}
          descriptionSelector={descriptionSelector}
          setDescriptionSelector={setDescriptionSelector}
          descriptionSelectorType={descriptionSelectorType}
          setDescriptionSelectorType={setDescriptionSelectorType}
          startDateSelector={startDateSelector}
          setStartDateSelector={setStartDateSelector}
          startDateSelectorType={startDateSelectorType}
          setStartDateSelectorType={setStartDateSelectorType}
          endDateSelector={endDateSelector}
          setEndDateSelector={setEndDateSelector}
          endDateSelectorType={endDateSelectorType}
          setEndDateSelectorType={setEndDateSelectorType}

          autoScroll={autoScroll}
          setAutoScroll={setAutoScroll}
          maxScrollHeight={maxScrollHeight}
          setMaxScrollHeight={setMaxScrollHeight}
          waitAfterScroll={waitAfterScroll}
          setWaitAfterScroll={setWaitAfterScroll}
          autoCrawlEnabled={autoCrawlEnabled}
          setAutoCrawlEnabled={setAutoCrawlEnabled}

          handlePreview={handlePreview}
          handleSaveAndCrawl={handleSaveAndCrawl}
          previewLoading={previewLoading}
          loading={loading}
          previewItem={previewItem}
          previewContentType={previewContentType}
          queueStatus={queueStatus}
          handleSyncNextSetting={handleSyncNextSetting}
          syncingNext={syncingNext}
        />
      )}

      {modalState && (
        <ItemFormModal
          key={`${modalState.type}-${modalState.item?.id || 'new'}`}
          modalState={modalState}
          onClose={() => setModalState(null)}
          onSave={handleSaveItemModal}
          saving={modalSaving}
        />
      )}
    </div>
  )
}

export default App
