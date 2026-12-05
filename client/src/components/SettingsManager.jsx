import { useState } from 'react'

function formatDateVN(isoDate) {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return ''
  const [y, m, d] = isoDate.split('-')
  return `${d}/${m}/${y}`
}

function SettingsManager({
  settings,
  selectedSettingId,
  handleSelectSetting,
  handleNewSetting,
  handleDeleteSetting,
  handleToggleSettingScheduler,

  // Form states and handlers
  contentType, setContentType,
  configName, setConfigName,
  url, setUrl,
  itemSelector, setItemSelector,
  itemSelectorType, setItemSelectorType,
  titleSelector, setTitleSelector,
  titleSelectorType, setTitleSelectorType,
  imageSelector, setImageSelector,
  imageSelectorType, setImageSelectorType,
  descriptionSelector, setDescriptionSelector,
  descriptionSelectorType, setDescriptionSelectorType,
  startDateSelector, setStartDateSelector,
  startDateSelectorType, setStartDateSelectorType,
  endDateSelector, setEndDateSelector,
  endDateSelectorType, setEndDateSelectorType,
  autoScroll, setAutoScroll,
  maxScrollHeight, setMaxScrollHeight,
  waitAfterScroll, setWaitAfterScroll,
  autoCrawlEnabled, setAutoCrawlEnabled,

  // Submit handlers
  handlePreview,
  handleSaveAndCrawl,
  previewLoading,
  loading,
  previewItem,
  previewContentType,
  queueStatus,
  handleSyncNextSetting,
  syncingNext
}) {
  const [showAdvanced, setShowAdvanced] = useState(false)
  const isEvent = contentType === 'event'
  const selectedSetting = settings.find((s) => s.id === selectedSettingId) || null

  return (
    <div className="settings-manager">
      {/* Sidebar list */}
      <div className="settings-list-container panel">
        <div className="sidebar-header">
          <h3>Cấu hình đã lưu ({settings.length})</h3>
          <button type="button" className="btn-new-setting" onClick={handleNewSetting}>
            + Thêm mới
          </button>
        </div>

        <div className="settings-list">
          {settings.length === 0 ? (
            <p className="empty-sidebar">Chưa có cấu hình nào được lưu.</p>
          ) : (
            settings.map((s) => {
              const sType = s.contentType === 'event' ? 'event' : 'post'
              return (
                <div
                  key={s.id}
                  className={`setting-item ${selectedSettingId === s.id ? 'active' : ''}`}
                  onClick={() => handleSelectSetting(s)}
                >
                  <div className="setting-info">
                    <div className="setting-title-row">
                      <span
                        className={`setting-type-badge ${
                          sType === 'event' ? 'badge-type-event' : 'badge-type-post'
                        }`}
                      >
                        {sType === 'event' ? 'EVENT' : 'POST'}
                      </span>
                      <h4>{s.name}</h4>
                    </div>
                    <p className="setting-url" title={s.url}>{s.url}</p>
                    {s.lastCrawled && (
                      <span className="last-crawled">
                        Cập nhật:{' '}
                        {new Date(s.lastCrawled).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit'
                        })}
                      </span>
                    )}
                  </div>
                  <div className="setting-actions">
                    <button
                      type="button"
                      className={`btn-toggle-auto ${s.autoCrawlEnabled ? 'enabled' : ''}`}
                      onClick={(e) => handleToggleSettingScheduler(s, e)}
                      title={s.autoCrawlEnabled ? 'Auto crawl: Bật (7:00 sáng)' : 'Auto crawl: Tắt'}
                    >
                      ⏰
                    </button>
                    <button
                      type="button"
                      className="btn-delete"
                      onClick={(e) => handleDeleteSetting(s.id, e)}
                      title="Xóa"
                    >
                      🗑️
                    </button>
                  </div>
                </div>
              )
            })
          )}
        </div>
        <div className="queue-sidebar-box">
          <div className="queue-sidebar-top">
            <span className="queue-sidebar-title">🚦 Hàng đợi tuần tự</span>
            <span
              className={`queue-state-pill ${queueStatus?.running ? 'is-running' : 'is-idle'}`}
            >
              {queueStatus?.running
                ? `Đang chạy · ${queueStatus.pendingCount} chờ`
                : 'Đang rảnh'}
            </span>
          </div>
          {queueStatus?.running && (
            <p className="queue-current-job">
              Đang xử lý: <b>{queueStatus.running.name}</b>
            </p>
          )}
          <button
            type="button"
            className="btn-sync-next"
            onClick={handleSyncNextSetting}
            disabled={syncingNext || loading}
            title="Chỉ sync tuần tự đúng 1 nguồn chưa cào hôm nay (tránh quá tải server)"
          >
            {syncingNext ? 'Đang sync 1 nguồn...' : '▶️ Sync 1 nguồn tiếp theo'}
          </button>
        </div>
      </div>

      {/* Editor container */}
      <div className="editor-container">
        <form className="config-form panel" onSubmit={handleSaveAndCrawl}>
          <div className="form-header-row">
            <div className="form-header-top">
              <h3>{selectedSettingId ? 'Chỉnh sửa Cấu hình' : 'Tạo Cấu hình Mới'}</h3>
              {selectedSettingId && (
                <button type="button" className="btn-new-setting" onClick={handleNewSetting}>
                  + Tạo mới
                </button>
              )}
            </div>
            {selectedSetting && (
              <span className="edit-mode-hint">
                Đang chỉnh sửa: <b>{selectedSetting.name}</b> — bấm <b>Lưu thành bản mới</b> bên dưới nếu muốn thêm record mới vào DB thay vì ghi đè.
              </span>
            )}
          </div>

          {/* Content type selector: Post vs Event */}
          <div className="content-type-group">
            <span className="field-label">Loại dữ liệu cào & lưu vào DB</span>
            <div className="type-switcher">
              <button
                type="button"
                className={`type-option ${!isEvent ? 'active-post' : ''}`}
                onClick={() => setContentType('post')}
              >
                📰 Bài viết (Post)
              </button>
              <button
                type="button"
                className={`type-option ${isEvent ? 'active-event' : ''}`}
                onClick={() => setContentType('event')}
              >
                🎉 Sự kiện (Event)
              </button>
            </div>
          </div>

          <label>
            Tên cấu hình
            <input
              value={configName}
              onChange={(e) => setConfigName(e.target.value)}
              placeholder={isEvent ? 'Ví dụ: Tokyo Art Events' : 'Ví dụ: Tokyo Weekender News'}
              required
            />
          </label>

          <label>
            URL trang đích
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://example.com/events"
              required
            />
          </label>

          <label>
            Selector từng card (Item Container)
            <div className="input-group">
              <input
                value={itemSelector}
                onChange={(e) => setItemSelector(e.target.value)}
                placeholder=".card hoặc article"
              />
              <select value={itemSelectorType} onChange={(e) => setItemSelectorType(e.target.value)}>
                <option value="css">CSS Selector</option>
                <option value="class">Tên Class</option>
                <option value="tag">Thẻ HTML</option>
                <option value="id">ID</option>
              </select>
            </div>
          </label>

          {isEvent ? (
            <>
              <div className="selectors-grid">
                <label>
                  Selector Tên sự kiện (Title)
                  <div className="input-group">
                    <input
                      value={titleSelector}
                      onChange={(e) => setTitleSelector(e.target.value)}
                      placeholder="h2 hoặc .event-title"
                    />
                    <select
                      value={titleSelectorType}
                      onChange={(e) => setTitleSelectorType(e.target.value)}
                    >
                      <option value="css">CSS</option>
                      <option value="class">Class</option>
                      <option value="tag">Tag</option>
                      <option value="id">ID</option>
                    </select>
                  </div>
                </label>

                <label>
                  Selector Hình ảnh (ảnh nhỏ)
                  <div className="input-group">
                    <input
                      value={imageSelector}
                      onChange={(e) => setImageSelector(e.target.value)}
                      placeholder="img hoặc .thumb"
                    />
                    <select
                      value={imageSelectorType}
                      onChange={(e) => setImageSelectorType(e.target.value)}
                    >
                      <option value="css">CSS</option>
                      <option value="class">Class</option>
                      <option value="tag">Tag</option>
                      <option value="id">ID</option>
                    </select>
                  </div>
                </label>
              </div>

              {/* Event date selectors */}
              <div className="event-date-box">
                <div className="event-date-box-title">
                  📅 Thiết lập ngày cho Card Sự kiện
                </div>
                <p className="field-hint">
                  Hệ thống so sánh <b>ngày kết thúc</b> với ngày hôm nay để tự loại sự kiện quá hạn.
                  Nếu trang web ghi chung 1 chuỗi khoảng ngày (vd: <code>Dec 5 - 20, 2026</code> hoặc{' '}
                  <code>2026年12月5日〜20日</code>), chỉ cần nhập vào ô <b>Ngày kết thúc / Khoảng ngày</b>.
                </p>

                <div className="selectors-grid">
                  <label>
                    Selector Ngày kết thúc / Khoảng ngày
                    <div className="input-group">
                      <input
                        value={endDateSelector}
                        onChange={(e) => setEndDateSelector(e.target.value)}
                        placeholder=".event-date hoặc time"
                      />
                      <select
                        value={endDateSelectorType}
                        onChange={(e) => setEndDateSelectorType(e.target.value)}
                      >
                        <option value="css">CSS</option>
                        <option value="class">Class</option>
                        <option value="tag">Tag</option>
                        <option value="id">ID</option>
                      </select>
                    </div>
                  </label>

                  <label>
                    Selector Ngày bắt đầu (tùy chọn)
                    <div className="input-group">
                      <input
                        value={startDateSelector}
                        onChange={(e) => setStartDateSelector(e.target.value)}
                        placeholder="Để trống nếu gộp chung"
                      />
                      <select
                        value={startDateSelectorType}
                        onChange={(e) => setStartDateSelectorType(e.target.value)}
                      >
                        <option value="css">CSS</option>
                        <option value="class">Class</option>
                        <option value="tag">Tag</option>
                        <option value="id">ID</option>
                      </select>
                    </div>
                  </label>
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="selectors-grid">
                <label>
                  Selector Title
                  <div className="input-group">
                    <input
                      value={titleSelector}
                      onChange={(e) => setTitleSelector(e.target.value)}
                      placeholder="h2 hoặc .title"
                    />
                    <select
                      value={titleSelectorType}
                      onChange={(e) => setTitleSelectorType(e.target.value)}
                    >
                      <option value="css">CSS</option>
                      <option value="class">Class</option>
                      <option value="tag">Tag</option>
                      <option value="id">ID</option>
                    </select>
                  </div>
                </label>

                <label>
                  Selector Mô tả
                  <div className="input-group">
                    <input
                      value={descriptionSelector}
                      onChange={(e) => setDescriptionSelector(e.target.value)}
                      placeholder="p hoặc .desc"
                    />
                    <select
                      value={descriptionSelectorType}
                      onChange={(e) => setDescriptionSelectorType(e.target.value)}
                    >
                      <option value="css">CSS</option>
                      <option value="class">Class</option>
                      <option value="tag">Tag</option>
                      <option value="id">ID</option>
                    </select>
                  </div>
                </label>
              </div>

              <label>
                Selector Hình ảnh
                <div className="input-group">
                  <input
                    value={imageSelector}
                    onChange={(e) => setImageSelector(e.target.value)}
                    placeholder="img hoặc .thumb"
                  />
                  <select
                    value={imageSelectorType}
                    onChange={(e) => setImageSelectorType(e.target.value)}
                  >
                    <option value="css">CSS Selector</option>
                    <option value="class">Tên Class</option>
                    <option value="tag">Thẻ HTML</option>
                    <option value="id">ID</option>
                  </select>
                </div>
              </label>
            </>
          )}

          {/* Collapsible Advanced settings */}
          <div className="advanced-toggle" onClick={() => setShowAdvanced(!showAdvanced)}>
            <span>{showAdvanced ? '▼' : '▶'} Tùy chọn cào nâng cao (Lazy & Auto Scroll)</span>
          </div>

          {showAdvanced && (
            <div className="advanced-panel">
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={autoScroll}
                  onChange={(e) => setAutoScroll(e.target.checked)}
                />
                Tự động cuộn trang (Auto Scroll)
              </label>

              <label>
                Cuộn tối đa (px)
                <input
                  type="number"
                  value={maxScrollHeight}
                  onChange={(e) => setMaxScrollHeight(Number(e.target.value) || 0)}
                  placeholder="5000"
                  disabled={!autoScroll}
                />
              </label>

              <label>
                Chờ tải ảnh và lazy items
                <select
                  value={waitAfterScroll}
                  onChange={(e) => setWaitAfterScroll(Number(e.target.value))}
                >
                  <option value={0}>Không chờ</option>
                  <option value={1000}>1 giây</option>
                  <option value={2000}>2 giây (Mặc định)</option>
                  <option value={3000}>3 giây</option>
                  <option value={5000}>5 giây</option>
                </select>
              </label>

              <label className="checkbox-label" style={{ marginTop: '10px' }}>
                <input
                  type="checkbox"
                  checked={autoCrawlEnabled}
                  onChange={(e) => setAutoCrawlEnabled(e.target.checked)}
                />
                Auto crawl hàng ngày (7:00 sáng)
              </label>
            </div>
          )}

          <div className={`form-buttons ${selectedSettingId ? 'form-buttons-three' : ''}`}>
            <button
              type="button"
              className="btn-preview"
              onClick={handlePreview}
              disabled={previewLoading || loading}
            >
              {previewLoading ? 'Đang tải thử...' : 'Xem thử 1 Card'}
            </button>

            <button type="submit" className="btn-save-crawl" disabled={loading || previewLoading}>
              {loading
                ? 'Đang crawl & lưu...'
                : selectedSettingId
                  ? 'Cập nhật & Crawl'
                  : 'Tạo mới & Crawl'}
            </button>

            {selectedSettingId && (
              <button
                type="button"
                className="btn-save-as-new"
                onClick={(e) => handleSaveAndCrawl(e, { forceCreateNew: true })}
                disabled={loading || previewLoading}
                title="Lưu form hiện tại thành 1 cấu hình mới trong DB (không ghi đè bản đang chọn)"
              >
                + Lưu thành bản mới
              </button>
            )}
          </div>
        </form>

        {/* Live Preview Panel */}
        {previewItem && (
          <div className="preview-container panel">
            <h4>
              Bản xem thử 1 card {previewContentType === 'event' ? '(Sự kiện - Nhỏ gọn)' : '(Bài viết)'}:
            </h4>

            {previewContentType === 'event' ? (
              <>
                <div className="event-compact-card preview-card">
                  <div className="event-compact-thumb">
                    {previewItem.image ? (
                      <img src={previewItem.image} alt={previewItem.title} />
                    ) : (
                      <div className="event-thumb-placeholder">🎉</div>
                    )}
                  </div>
                  <div className="event-compact-body">
                    <div className="event-compact-meta">
                      <span className="event-date-pill">
                        📅{' '}
                        {previewItem.startDate
                          ? `${formatDateVN(previewItem.startDate)} → ${formatDateVN(previewItem.endDate)}`
                          : previewItem.endDate
                            ? `Đến ${formatDateVN(previewItem.endDate)}`
                            : 'Chưa nhận diện được ngày kết thúc'}
                      </span>
                    </div>
                    <h4 className="event-compact-title">{previewItem.title}</h4>
                    <div className="preview-footer">
                      <a
                        href={previewItem.href}
                        target="_blank"
                        rel="noreferrer"
                        className="btn-link-raw"
                      >
                        Xem liên kết gốc 🔗
                      </a>
                    </div>
                  </div>
                </div>
                {previewItem.rawDate && (
                  <p className="preview-tip">
                    Chuỗi ngày gốc bóc tách được: <code>{previewItem.rawDate}</code>
                  </p>
                )}
                {!previewItem.endDate && (
                  <p className="error" style={{ marginTop: '8px' }}>
                    ⚠️ Chưa parse được ngày kết thúc (endDate). Hãy kiểm tra lại Selector Ngày kết thúc / Khoảng ngày.
                  </p>
                )}
              </>
            ) : (
              <div className="event-card preview-card">
                {previewItem.image ? (
                  <img src={previewItem.image} alt={previewItem.title} />
                ) : (
                  <div className="placeholder">Không có hình ảnh</div>
                )}
                <div className="card-body">
                  <h3>{previewItem.title}</h3>
                  <p>{previewItem.description}</p>
                  <div className="preview-footer">
                    <a
                      href={previewItem.href}
                      target="_blank"
                      rel="noreferrer"
                      className="btn-link-raw"
                    >
                      Xem liên kết gốc 🔗
                    </a>
                  </div>
                </div>
              </div>
            )}

            <p className="preview-tip">
              💡 Nếu thông tin hiển thị đúng, nhấn nút <b>Lưu & Crawl</b> bên trên để bắt đầu cào
              đầy đủ và lưu vào database ({previewContentType === 'event' ? 'events' : 'posts'}).
            </p>
          </div>
        )}
      </div>
    </div>
  )
}

export default SettingsManager
