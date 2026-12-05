import { useState } from 'react'

function getTodayIsoTokyo() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date())
}

function formatDateVN(isoDate) {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return ''
  const [y, m, d] = isoDate.split('-')
  return `${d}/${m}/${y}`
}

function getEventCountdown(startDate, endDate) {
  if (!endDate || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) return null
  const today = getTodayIsoTokyo()
  const todayMs = Date.parse(`${today}T00:00:00Z`)
  const endMs = Date.parse(`${endDate}T00:00:00Z`)
  const diffDays = Math.round((endMs - todayMs) / (1000 * 60 * 60 * 24))

  if (diffDays < 0) return { label: 'Đã kết thúc', tone: 'past' }
  if (diffDays === 0) return { label: 'Kết thúc hôm nay', tone: 'urgent' }
  if (startDate && startDate <= today && today <= endDate) {
    return { label: `Đang diễn ra · còn ${diffDays} ngày`, tone: 'ongoing' }
  }
  if (diffDays <= 3) return { label: `Còn ${diffDays} ngày`, tone: 'urgent' }
  return { label: `Còn ${diffDays} ngày`, tone: 'upcoming' }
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

function EventsDashboard({
  events,
  posts,
  activeFilter,
  setActiveFilter,
  handleToggleTag,
  handleDeleteItem,
  onOpenCreateModal,
  onOpenEditModal
}) {
  const [sectionView, setSectionView] = useState('both') // 'both' | 'events' | 'posts'

  const filteredEvents = filterByStatus(events, activeFilter)
  const filteredPosts = filterByStatus(posts, activeFilter)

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

  return (
    <div className="events-dashboard">
      <div className="dashboard-top-row">
        <div className="dashboard-intro">
          <h2>Tokyo Event & Post Hub</h2>
          <p className="subtitle">
            Tách biệt Sự kiện (tự sắp xếp theo ngày & tự loại bỏ khi quá hạn) và Bài viết.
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
              <h3>🎉 Sự kiện sắp tới ({filteredEvents.length})</h3>
              <span className="section-hint">
                Sắp xếp theo ngày kết thúc · Tự động loại bỏ sự kiện quá hạn
              </span>
            </div>
            <button
              type="button"
              className="btn-add-item btn-add-event"
              onClick={() => onOpenCreateModal('event')}
            >
              + Thêm Sự kiện
            </button>
          </div>

          {filteredEvents.length === 0 ? (
            <div className="empty-events panel">
              <p>Chưa có sự kiện nào phù hợp với bộ lọc hiện tại.</p>
            </div>
          ) : (
            <div className="event-compact-grid">
              {filteredEvents.map((ev) => {
                const tags = ev.statusTags || []
                const countdown = getEventCountdown(ev.startDate, ev.endDate)
                const dateLabel = ev.startDate
                  ? `${formatDateVN(ev.startDate)} → ${formatDateVN(ev.endDate)}`
                  : ev.endDate
                    ? `Đến ${formatDateVN(ev.endDate)}`
                    : 'Chưa rõ ngày'

                return (
                  <div
                    key={ev.id}
                    className={`event-compact-card ${tags.includes('ignored') ? 'ignored-card' : ''}`}
                  >
                    <div className="event-compact-thumb">
                      {ev.image ? (
                        <img src={ev.image} alt={ev.title} />
                      ) : (
                        <div className="event-thumb-placeholder">🎉</div>
                      )}
                    </div>

                    <div className="event-compact-body">
                      <div className="event-compact-meta">
                        <span className="event-date-pill">📅 {dateLabel}</span>
                        {countdown && (
                          <span className={`event-countdown-pill tone-${countdown.tone}`}>
                            {countdown.label}
                          </span>
                        )}
                        {tags.includes('read') && <span className="badge badge-read">Đã đọc</span>}
                        {tags.includes('ignored') && (
                          <span className="badge badge-ignored">Bỏ qua</span>
                        )}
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
                          title={
                            tags.includes('ignored') ? 'Quan tâm lại' : 'Đánh dấu Không quan tâm'
                          }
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
              })}
            </div>
          )}
        </section>
      )}

      {/* ==================== SECTION 2: POSTS ==================== */}
      {(sectionView === 'both' || sectionView === 'posts') && (
        <section className="content-section">
          <div className="section-header">
            <div className="section-title-group">
              <h3>📰 Bài viết đã thu thập ({filteredPosts.length})</h3>
              <span className="section-hint">Tin tức, địa điểm, gợi ý tại Tokyo</span>
            </div>
            <button
              type="button"
              className="btn-add-item"
              onClick={() => onOpenCreateModal('post')}
            >
              + Thêm Bài viết
            </button>
          </div>

          {filteredPosts.length === 0 ? (
            <div className="empty-events panel">
              <p>Không có bài viết nào phù hợp với bộ lọc hiện tại.</p>
            </div>
          ) : (
            <div className="card-grid">
              {filteredPosts.map((item) => {
                const tags = item.statusTags || []
                return (
                  <div
                    key={item.id}
                    className={`event-card ${tags.includes('ignored') ? 'ignored-card' : ''}`}
                  >
                    {item.image ? (
                      <img src={item.image} alt={item.title} />
                    ) : (
                      <div className="placeholder">Không có hình ảnh</div>
                    )}
                    <div className="card-body">
                      <div className="card-badges">
                        {tags.includes('read') && <span className="badge badge-read">Đã đọc</span>}
                        {tags.includes('ignored') && (
                          <span className="badge badge-ignored">Bỏ qua</span>
                        )}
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
                          title={
                            tags.includes('ignored') ? 'Quan tâm lại' : 'Đánh dấu Không quan tâm'
                          }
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
              })}
            </div>
          )}
        </section>
      )}
    </div>
  )
}

export default EventsDashboard
