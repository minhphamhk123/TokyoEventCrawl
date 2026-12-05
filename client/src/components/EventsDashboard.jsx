import { useState, useMemo } from 'react'

function getTodayIsoTokyo() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date())
}

function getTokyoDateFromIso(isoString) {
  if (!isoString) return ''
  const d = new Date(isoString)
  if (Number.isNaN(d.getTime())) return ''
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(d)
}

function isIsoDate(val) {
  return typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val)
}

function formatDateVN(isoDate) {
  if (!isIsoDate(isoDate)) return ''
  const [y, m, d] = isoDate.split('-')
  return `${d}/${m}/${y}`
}

function isEventHappeningToday(ev, today) {
  if (!ev || !isIsoDate(ev.endDate) || ev.endDate < today) return false
  if (isIsoDate(ev.startDate)) {
    return ev.startDate <= today && today <= ev.endDate
  }
  return ev.endDate === today
}

function sortEventsNearestFirst(list, today) {
  return [...list].sort((a, b) => {
    const aHasEnd = isIsoDate(a.endDate)
    const bHasEnd = isIsoDate(b.endDate)
    if (aHasEnd !== bHasEnd) return aHasEnd ? -1 : 1

    const aToday = isEventHappeningToday(a, today)
    const bToday = isEventHappeningToday(b, today)
    if (aToday !== bToday) return aToday ? -1 : 1

    const aEnd = aHasEnd ? a.endDate : '9999-12-31'
    const bEnd = bHasEnd ? b.endDate : '9999-12-31'

    if (aToday && bToday) {
      if (aEnd !== bEnd) return aEnd.localeCompare(bEnd)
      return String(a.title || '').localeCompare(String(b.title || ''))
    }

    const aNearest = isIsoDate(a.startDate) && a.startDate > today ? a.startDate : aEnd
    const bNearest = isIsoDate(b.startDate) && b.startDate > today ? b.startDate : bEnd
    if (aNearest !== bNearest) return aNearest.localeCompare(bNearest)
    if (aEnd !== bEnd) return aEnd.localeCompare(bEnd)
    return String(a.title || '').localeCompare(String(b.title || ''))
  })
}

function sortPostsNewestFirst(list) {
  return [...list].sort((a, b) =>
    String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
  )
}

function getEventCountdown(startDate, endDate, today) {
  if (!isIsoDate(endDate)) return null
  const todayMs = Date.parse(`${today}T00:00:00Z`)
  const endMs = Date.parse(`${endDate}T00:00:00Z`)
  const diffEnd = Math.round((endMs - todayMs) / (1000 * 60 * 60 * 24))

  if (diffEnd < 0) return { label: 'Đã kết thúc', tone: 'past' }
  if (diffEnd === 0) return { label: 'Hôm nay', tone: 'today' }
  if (isIsoDate(startDate) && startDate <= today && today <= endDate) {
    return { label: `Hôm nay · còn ${diffEnd} ngày`, tone: 'today' }
  }
  if (isIsoDate(startDate) && startDate > today) {
    const startMs = Date.parse(`${startDate}T00:00:00Z`)
    const diffStart = Math.round((startMs - todayMs) / (1000 * 60 * 60 * 24))
    if (diffStart === 1) return { label: 'Bắt đầu ngày mai', tone: 'urgent' }
    return { label: `Sau ${diffStart} ngày`, tone: 'upcoming' }
  }
  if (diffEnd <= 3) return { label: `Còn ${diffEnd} ngày`, tone: 'urgent' }
  return { label: `Còn ${diffEnd} ngày`, tone: 'upcoming' }
}

function filterByStatus(list, activeFilter) {
  return list.filter((item) => {
    const tags = item.statusTags || []
    switch (activeFilter) {
      case 'read':
        return tags.includes('read') && !tags.includes('ignored')
      case 'ignored':
        return tags.includes('ignored')
      case 'unread':
        return !tags.includes('read') && !tags.includes('ignored')
      case 'all':
      default:
        return true
    }
  })
}

function BulkActionBar({
  selectedCount,
  totalVisible,
  onSelectAll,
  onClearSelection,
  onBulkAction,
  onBulkDelete,
  disabled,
  tone = 'post'
}) {
  if (selectedCount === 0) return null
  return (
    <div className={`bulk-action-bar tone-${tone}`}>
      <div className="bulk-info">
        <span className="bulk-count-pill">Đã chọn {selectedCount}/{totalVisible}</span>
        {selectedCount < totalVisible && (
          <button type="button" className="bulk-link-btn" onClick={onSelectAll} disabled={disabled}>
            Chọn tất cả ({totalVisible})
          </button>
        )}
        <button type="button" className="bulk-link-btn" onClick={onClearSelection} disabled={disabled}>
          Bỏ chọn
        </button>
      </div>
      <div className="bulk-buttons">
        <button
          type="button"
          className="bulk-btn bulk-btn-read"
          onClick={() => onBulkAction('mark_read')}
          disabled={disabled}
        >
          👁️ Đã xem
        </button>
        <button
          type="button"
          className="bulk-btn"
          onClick={() => onBulkAction('mark_unread')}
          disabled={disabled}
        >
          📩 Chưa xem
        </button>
        <button
          type="button"
          className="bulk-btn"
          onClick={() => onBulkAction('mark_ignored')}
          disabled={disabled}
        >
          🚫 Bỏ qua
        </button>
        <button
          type="button"
          className="bulk-btn bulk-btn-danger"
          onClick={onBulkDelete}
          disabled={disabled}
        >
          🗑️ Xóa ({selectedCount})
        </button>
      </div>
    </div>
  )
}

function EventsDashboard({
  events,
  posts,
  activeFilter,
  setActiveFilter,
  handleToggleTag,
  handleDeleteItem,
  handleBulkTags,
  handleBulkDelete,
  bulkBusy,
  onOpenCreateModal,
  onOpenEditModal
}) {
  const [sectionView, setSectionView] = useState('both') // 'both' | 'events' | 'posts'
  const [selectedEventIds, setSelectedEventIds] = useState([])
  const [selectedPostIds, setSelectedPostIds] = useState([])

  const today = getTodayIsoTokyo()

  const sortedFilteredEvents = useMemo(
    () => sortEventsNearestFirst(filterByStatus(events, activeFilter), today),
    [events, activeFilter, today]
  )

  const sortedFilteredPosts = useMemo(
    () => sortPostsNewestFirst(filterByStatus(posts, activeFilter)),
    [posts, activeFilter]
  )

  // Split Events into "Today (Red zone)" vs "Upcoming"
  const todayEvents = useMemo(
    () => sortedFilteredEvents.filter((ev) => isEventHappeningToday(ev, today)),
    [sortedFilteredEvents, today]
  )
  const upcomingEvents = useMemo(
    () => sortedFilteredEvents.filter((ev) => !isEventHappeningToday(ev, today)),
    [sortedFilteredEvents, today]
  )

  // Split Posts into "Crawled Today (Yellow zone)" vs "Older"
  const todayPosts = useMemo(
    () => sortedFilteredPosts.filter((p) => getTokyoDateFromIso(p.createdAt) === today),
    [sortedFilteredPosts, today]
  )
  const olderPosts = useMemo(
    () => sortedFilteredPosts.filter((p) => getTokyoDateFromIso(p.createdAt) !== today),
    [sortedFilteredPosts, today]
  )

  // Visible selected IDs (auto-pruned against currently visible items)
  const visibleEventIdSet = useMemo(
    () => new Set(sortedFilteredEvents.map((e) => e.id)),
    [sortedFilteredEvents]
  )
  const visiblePostIdSet = useMemo(
    () => new Set(sortedFilteredPosts.map((p) => p.id)),
    [sortedFilteredPosts]
  )

  const activeSelectedEventIds = selectedEventIds.filter((id) => visibleEventIdSet.has(id))
  const activeSelectedPostIds = selectedPostIds.filter((id) => visiblePostIdSet.has(id))

  const toggleSelectEvent = (id) => {
    setSelectedEventIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    )
  }

  const toggleSelectPost = (id) => {
    setSelectedPostIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    )
  }

  const toggleSelectSubset = (subset, currentSelected, setSelected) => {
    const subsetIds = subset.map((item) => item.id)
    const allSelected = subsetIds.length > 0 && subsetIds.every((id) => currentSelected.includes(id))
    if (allSelected) {
      const subsetSet = new Set(subsetIds)
      setSelected((prev) => prev.filter((id) => !subsetSet.has(id)))
    } else {
      setSelected((prev) => Array.from(new Set([...prev, ...subsetIds])))
    }
  }

  const runEventBulkTags = async (action) => {
    const ok = await handleBulkTags('event', activeSelectedEventIds, action)
    if (ok) setSelectedEventIds([])
  }

  const runEventBulkDelete = async () => {
    const ok = await handleBulkDelete('event', activeSelectedEventIds)
    if (ok) setSelectedEventIds([])
  }

  const runPostBulkTags = async (action) => {
    const ok = await handleBulkTags('post', activeSelectedPostIds, action)
    if (ok) setSelectedPostIds([])
  }

  const runPostBulkDelete = async () => {
    const ok = await handleBulkDelete('post', activeSelectedPostIds)
    if (ok) setSelectedPostIds([])
  }

  const combinedForCounts =
    sectionView === 'events'
      ? events
      : sectionView === 'posts'
        ? posts
        : [...events, ...posts]

  const unreadCount = combinedForCounts.filter(
    (item) => !(item.statusTags || []).some((t) => ['read', 'ignored'].includes(t))
  ).length
  const readCount = combinedForCounts.filter(
    (item) => (item.statusTags || []).includes('read') && !(item.statusTags || []).includes('ignored')
  ).length
  const ignoredCount = combinedForCounts.filter((item) =>
    (item.statusTags || []).includes('ignored')
  ).length

  const renderEventCard = (ev, isTodayCard = false) => {
    const tags = ev.statusTags || []
    const isSelected = activeSelectedEventIds.includes(ev.id)
    const countdown = getEventCountdown(ev.startDate, ev.endDate, today)
    const dateLabel = ev.startDate
      ? `${formatDateVN(ev.startDate)} → ${formatDateVN(ev.endDate)}`
      : ev.endDate
        ? `Đến ${formatDateVN(ev.endDate)}`
        : 'Chưa rõ ngày'

    return (
      <div
        key={ev.id}
        className={`event-compact-card ${isTodayCard ? 'event-today-card' : ''} ${
          isSelected ? 'card-selected' : ''
        } ${tags.includes('ignored') ? 'ignored-card' : ''}`}
      >
        <label
          className="card-select-check event-check"
          title="Chọn sự kiện"
          onClick={(e) => e.stopPropagation()}
        >
          <input
            type="checkbox"
            checked={isSelected}
            onChange={() => toggleSelectEvent(ev.id)}
          />
          <span className="checkmark" />
        </label>

        <div className="event-compact-thumb">
          {ev.image ? (
            <img src={ev.image} alt={ev.title} />
          ) : (
            <div className="event-thumb-placeholder">🎉</div>
          )}
        </div>

        <div className="event-compact-body">
          <div className="event-compact-meta">
            <span className={`event-date-pill ${isTodayCard ? 'date-pill-today' : ''}`}>
              📅 {dateLabel}
            </span>
            {countdown && (
              <span className={`event-countdown-pill tone-${countdown.tone}`}>
                {countdown.label}
              </span>
            )}
            {tags.includes('read') && <span className="badge badge-read">Đã đọc</span>}
            {tags.includes('ignored') && <span className="badge badge-ignored">Bỏ qua</span>}
          </div>

          <h4 className="event-compact-title" title={ev.title}>
            {ev.title || 'Untitled event'}
          </h4>

          <div className="event-compact-actions">
            {ev.href && (
              <a
                href={ev.href}
                target="_blank"
                rel="noreferrer"
                className="btn-visit btn-visit-sm"
                title="Mở link gốc"
              >
                🌐 Xem
              </a>
            )}
            <button
              type="button"
              className={`btn-tag btn-sm ${tags.includes('read') ? 'active' : ''}`}
              onClick={() => handleToggleTag('event', ev, 'read')}
              title={tags.includes('read') ? 'Bỏ đánh dấu Đã đọc' : 'Đánh dấu Đã đọc'}
            >
              👁️
            </button>
            <button
              type="button"
              className={`btn-tag btn-sm ${tags.includes('ignored') ? 'active' : ''}`}
              onClick={() => handleToggleTag('event', ev, 'ignored')}
              title={tags.includes('ignored') ? 'Quan tâm lại' : 'Đánh dấu Không quan tâm'}
            >
              🚫
            </button>
            <button
              type="button"
              className="btn-edit-item btn-sm"
              onClick={() => onOpenEditModal('event', ev)}
              title="Chỉnh sửa sự kiện"
            >
              ✏️
            </button>
            <button
              type="button"
              className="btn-delete-event btn-sm"
              onClick={() => handleDeleteItem('event', ev.id)}
              title="Xóa sự kiện"
            >
              🗑️
            </button>
          </div>
        </div>
      </div>
    )
  }

  const renderPostCard = (item, isTodayCard = false) => {
    const tags = item.statusTags || []
    const isSelected = activeSelectedPostIds.includes(item.id)

    return (
      <div
        key={item.id}
        className={`event-card ${isTodayCard ? 'post-today-card' : ''} ${
          isSelected ? 'card-selected' : ''
        } ${tags.includes('ignored') ? 'ignored-card' : ''}`}
      >
        <div className="post-media-wrap">
          <label
            className="card-select-check post-check"
            title="Chọn bài viết"
            onClick={(e) => e.stopPropagation()}
          >
            <input
              type="checkbox"
              checked={isSelected}
              onChange={() => toggleSelectPost(item.id)}
            />
            <span className="checkmark" />
          </label>

          {isTodayCard && <span className="post-new-ribbon">✨ Mới hôm nay</span>}

          {item.image ? (
            <img src={item.image} alt={item.title} />
          ) : (
            <div className="placeholder">Không có hình ảnh</div>
          )}
        </div>

        <div className="card-body">
          <div className="card-badges">
            {isTodayCard && <span className="badge badge-new-today">Hôm nay</span>}
            {tags.includes('read') && <span className="badge badge-read">Đã đọc</span>}
            {tags.includes('ignored') && <span className="badge badge-ignored">Bỏ qua</span>}
          </div>

          <h3>{item.title || 'Untitled post'}</h3>
          <p>{item.description || 'No description available.'}</p>

          <div className="card-actions">
            {item.href && (
              <a
                href={item.href}
                target="_blank"
                rel="noreferrer"
                className="btn-visit"
                title="Mở link gốc"
              >
                🌐 Xem
              </a>
            )}
            <button
              type="button"
              className={`btn-tag ${tags.includes('read') ? 'active' : ''}`}
              onClick={() => handleToggleTag('post', item, 'read')}
              title={tags.includes('read') ? 'Bỏ đánh dấu Đã đọc' : 'Đánh dấu Đã đọc'}
            >
              👁️
            </button>
            <button
              type="button"
              className={`btn-tag ${tags.includes('ignored') ? 'active' : ''}`}
              onClick={() => handleToggleTag('post', item, 'ignored')}
              title={tags.includes('ignored') ? 'Quan tâm lại' : 'Đánh dấu Không quan tâm'}
            >
              🚫
            </button>
            <button
              type="button"
              className="btn-edit-item"
              onClick={() => onOpenEditModal('post', item)}
              title="Chỉnh sửa bài viết"
            >
              ✏️
            </button>
            <button
              type="button"
              className="btn-delete-event"
              onClick={() => handleDeleteItem('post', item.id)}
              title="Xóa bài viết"
            >
              🗑️
            </button>
          </div>
        </div>
      </div>
    )
  }

  const allEventsSelected =
    sortedFilteredEvents.length > 0 &&
    activeSelectedEventIds.length === sortedFilteredEvents.length
  const allPostsSelected =
    sortedFilteredPosts.length > 0 && activeSelectedPostIds.length === sortedFilteredPosts.length

  return (
    <div className="events-dashboard">
      <div className="dashboard-top-row">
        <div className="dashboard-intro">
          <h2>Tokyo Event & Post Hub</h2>
          <p className="subtitle">
            Sự kiện gần nhất xếp lên đầu · Bài viết mới hôm nay nổi bật riêng · Hỗ trợ chọn nhiều.
          </p>
        </div>

        {/* View switcher */}
        <div className="section-switcher">
          <button
            type="button"
            className={`switch-btn ${sectionView === 'both' ? 'active' : ''}`}
            onClick={() => setSectionView('both')}
          >
            Tất cả (2 phần)
          </button>
          <button
            type="button"
            className={`switch-btn ${sectionView === 'events' ? 'active' : ''}`}
            onClick={() => setSectionView('events')}
          >
            🎉 Sự kiện ({events.length})
          </button>
          <button
            type="button"
            className={`switch-btn ${sectionView === 'posts' ? 'active' : ''}`}
            onClick={() => setSectionView('posts')}
          >
            📰 Bài viết ({posts.length})
          </button>
        </div>
      </div>

      {/* Status Filter Bar */}
      <section className="filter-bar">
        <button
          className={`filter-btn ${activeFilter === 'unread' ? 'active' : ''}`}
          onClick={() => setActiveFilter('unread')}
        >
          Chưa đọc ({unreadCount})
        </button>
        <button
          className={`filter-btn ${activeFilter === 'read' ? 'active' : ''}`}
          onClick={() => setActiveFilter('read')}
        >
          Đã đọc ({readCount})
        </button>
        <button
          className={`filter-btn ${activeFilter === 'ignored' ? 'active' : ''}`}
          onClick={() => setActiveFilter('ignored')}
        >
          Không quan tâm ({ignoredCount})
        </button>
        <button
          className={`filter-btn ${activeFilter === 'all' ? 'active' : ''}`}
          onClick={() => setActiveFilter('all')}
        >
          Tất cả ({combinedForCounts.length})
        </button>
      </section>

      {/* ==================== SECTION 1: EVENTS ==================== */}
      {(sectionView === 'both' || sectionView === 'events') && (
        <section className="content-section">
          <div className="section-header">
            <div className="section-title-group">
              <h3>🎉 Sự kiện ({sortedFilteredEvents.length})</h3>
              <span className="section-hint">
                Gần nhất xếp lên đầu · Tự động loại bỏ khi quá ngày kết thúc
              </span>
            </div>
            <div className="section-header-actions">
              {sortedFilteredEvents.length > 0 && (
                <button
                  type="button"
                  className={`btn-select-all ${allEventsSelected ? 'active' : ''}`}
                  onClick={() =>
                    toggleSelectSubset(
                      sortedFilteredEvents,
                      activeSelectedEventIds,
                      setSelectedEventIds
                    )
                  }
                >
                  {allEventsSelected ? '✕ Bỏ chọn' : '☑️ Chọn tất cả'}
                </button>
              )}
              <button
                type="button"
                className="btn-add-item btn-add-event"
                onClick={() => onOpenCreateModal('event')}
              >
                + Thêm Sự kiện
              </button>
            </div>
          </div>

          <BulkActionBar
            selectedCount={activeSelectedEventIds.length}
            totalVisible={sortedFilteredEvents.length}
            onSelectAll={() => setSelectedEventIds(sortedFilteredEvents.map((e) => e.id))}
            onClearSelection={() => setSelectedEventIds([])}
            onBulkAction={runEventBulkTags}
            onBulkDelete={runEventBulkDelete}
            disabled={bulkBusy}
            tone="event"
          />

          {sortedFilteredEvents.length === 0 ? (
            <div className="empty-events panel">
              <p>Chưa có sự kiện nào phù hợp với bộ lọc hiện tại.</p>
            </div>
          ) : (
            <>
              {/* RED REMINDER SUBSECTION: Events happening today */}
              {todayEvents.length > 0 && (
                <div className="highlight-zone today-events-zone">
                  <div className="highlight-zone-header">
                    <div className="highlight-zone-title">
                      <span className="pulse-dot pulse-dot-red" />
                      <h4>Diễn ra hôm nay ({todayEvents.length})</h4>
                      <span className="zone-sub-note">Đừng bỏ lỡ sự kiện trong ngày hôm nay!</span>
                    </div>
                    <button
                      type="button"
                      className="btn-zone-select zone-select-red"
                      onClick={() =>
                        toggleSelectSubset(
                          todayEvents,
                          activeSelectedEventIds,
                          setSelectedEventIds
                        )
                      }
                    >
                      {todayEvents.every((e) => activeSelectedEventIds.includes(e.id))
                        ? 'Bỏ chọn mục này'
                        : 'Chọn tất cả hôm nay'}
                    </button>
                  </div>
                  <div className="event-compact-grid">
                    {todayEvents.map((ev) => renderEventCard(ev, true))}
                  </div>
                </div>
              )}

              {/* Upcoming Events */}
              {upcomingEvents.length > 0 && (
                <div className="subsection-block">
                  {todayEvents.length > 0 && (
                    <div className="subsection-label">
                      📆 Sự kiện sắp tới ({upcomingEvents.length})
                    </div>
                  )}
                  <div className="event-compact-grid">
                    {upcomingEvents.map((ev) => renderEventCard(ev, false))}
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* ==================== SECTION 2: POSTS ==================== */}
      {(sectionView === 'both' || sectionView === 'posts') && (
        <section className="content-section">
          <div className="section-header">
            <div className="section-title-group">
              <h3>📰 Bài viết đã thu thập ({sortedFilteredPosts.length})</h3>
              <span className="section-hint">
                Bài mới crawl hôm nay xếp lên đầu trong khu vực nổi bật
              </span>
            </div>
            <div className="section-header-actions">
              {sortedFilteredPosts.length > 0 && (
                <button
                  type="button"
                  className={`btn-select-all ${allPostsSelected ? 'active' : ''}`}
                  onClick={() =>
                    toggleSelectSubset(
                      sortedFilteredPosts,
                      activeSelectedPostIds,
                      setSelectedPostIds
                    )
                  }
                >
                  {allPostsSelected ? '✕ Bỏ chọn' : '☑️ Chọn tất cả'}
                </button>
              )}
              <button
                type="button"
                className="btn-add-item"
                onClick={() => onOpenCreateModal('post')}
              >
                + Thêm Bài viết
              </button>
            </div>
          </div>

          <BulkActionBar
            selectedCount={activeSelectedPostIds.length}
            totalVisible={sortedFilteredPosts.length}
            onSelectAll={() => setSelectedPostIds(sortedFilteredPosts.map((p) => p.id))}
            onClearSelection={() => setSelectedPostIds([])}
            onBulkAction={runPostBulkTags}
            onBulkDelete={runPostBulkDelete}
            disabled={bulkBusy}
            tone="post"
          />

          {sortedFilteredPosts.length === 0 ? (
            <div className="empty-events panel">
              <p>Không có bài viết nào phù hợp với bộ lọc hiện tại.</p>
            </div>
          ) : (
            <>
              {/* YELLOW/AMBER HIGHLIGHT SUBSECTION: Posts crawled today */}
              {todayPosts.length > 0 && (
                <div className="highlight-zone today-posts-zone">
                  <div className="highlight-zone-header">
                    <div className="highlight-zone-title">
                      <span className="pulse-dot pulse-dot-yellow" />
                      <h4>Bài viết mới hôm nay ({todayPosts.length})</h4>
                      <span className="zone-sub-note">Vừa được cập nhật trong hôm nay</span>
                    </div>
                    <button
                      type="button"
                      className="btn-zone-select zone-select-yellow"
                      onClick={() =>
                        toggleSelectSubset(todayPosts, activeSelectedPostIds, setSelectedPostIds)
                      }
                    >
                      {todayPosts.every((p) => activeSelectedPostIds.includes(p.id))
                        ? 'Bỏ chọn mục này'
                        : 'Chọn tất cả hôm nay'}
                    </button>
                  </div>
                  <div className="card-grid">
                    {todayPosts.map((item) => renderPostCard(item, true))}
                  </div>
                </div>
              )}

              {/* Older Posts */}
              {olderPosts.length > 0 && (
                <div className="subsection-block">
                  {todayPosts.length > 0 && (
                    <div className="subsection-label">
                      🗂️ Bài viết trước đó ({olderPosts.length})
                    </div>
                  )}
                  <div className="card-grid">
                    {olderPosts.map((item) => renderPostCard(item, false))}
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      )}
    </div>
  )
}

export default EventsDashboard
