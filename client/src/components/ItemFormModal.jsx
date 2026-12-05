import { useState, useEffect } from 'react'

function ItemFormModal({ modalState, onClose, onSave, saving }) {
  const type = modalState?.type || 'post' // 'post' | 'event'
  const item = modalState?.item || null
  const isEditing = Boolean(item?.id)

  const [title, setTitle] = useState(item?.title || '')
  const [description, setDescription] = useState(item?.description || '')
  const [image, setImage] = useState(item?.image || '')
  const [href, setHref] = useState(item?.href || '')
  const [startDate, setStartDate] = useState(item?.startDate || '')
  const [endDate, setEndDate] = useState(item?.endDate || '')
  const [localError, setLocalError] = useState('')

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLocalError('')

    if (!title.trim()) {
      setLocalError(type === 'event' ? 'Vui lòng nhập tên sự kiện.' : 'Vui lòng nhập tiêu đề bài viết.')
      return
    }

    if (type === 'event') {
      if (!endDate) {
        setLocalError('Ngày kết thúc là bắt buộc cho sự kiện.')
        return
      }
      if (startDate && startDate > endDate) {
        setLocalError('Ngày bắt đầu không thể sau ngày kết thúc.')
        return
      }
    }

    const payload =
      type === 'event'
        ? {
            title: title.trim(),
            image: image.trim(),
            href: href.trim(),
            startDate: startDate.trim(),
            endDate: endDate.trim()
          }
        : {
            title: title.trim(),
            description: description.trim(),
            image: image.trim(),
            href: href.trim()
          }

    try {
      await onSave(type, payload, item?.id || null)
    } catch (err) {
      setLocalError(err.message || 'Không thể lưu thay đổi.')
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>
            {isEditing
              ? type === 'event'
                ? '✏️ Chỉnh sửa Sự kiện'
                : '✏️ Chỉnh sửa Bài viết'
              : type === 'event'
                ? '🎉 Thêm Sự kiện mới'
                : '📰 Thêm Bài viết mới'}
          </h3>
          <button type="button" className="btn-modal-close" onClick={onClose} aria-label="Đóng">
            ✕
          </button>
        </div>

        {localError && <p className="error">{localError}</p>}

        <form className="modal-form" onSubmit={handleSubmit}>
          <label>
            {type === 'event' ? 'Tên sự kiện *' : 'Tiêu đề bài viết *'}
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={type === 'event' ? 'Ví dụ: Tokyo Art Book Fair' : 'Nhập tiêu đề bài viết...'}
              required
            />
          </label>

          {type === 'event' ? (
            <div className="selectors-grid">
              <label>
                Ngày bắt đầu (tùy chọn)
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                />
              </label>
              <label>
                Ngày kết thúc *
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  required
                />
              </label>
            </div>
          ) : (
            <label>
              Mô tả
              <textarea
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Mô tả ngắn nội dung bài viết..."
              />
            </label>
          )}

          <label>
            Đường dẫn hình ảnh {type === 'event' ? '(ảnh nhỏ)' : ''}
            <input
              value={image}
              onChange={(e) => setImage(e.target.value)}
              placeholder="https://..."
            />
          </label>

          {image && (
            <div className="modal-image-preview">
              <img src={image} alt="Preview" />
            </div>
          )}

          <label>
            Đường dẫn gốc (URL)
            <input
              value={href}
              onChange={(e) => setHref(e.target.value)}
              placeholder="https://..."
            />
          </label>

          <div className="modal-actions">
            <button type="button" className="btn-preview" onClick={onClose} disabled={saving}>
              Hủy
            </button>
            <button type="submit" className="btn-save-crawl" disabled={saving}>
              {saving ? 'Đang lưu...' : isEditing ? 'Lưu thay đổi' : 'Tạo mới'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

export default ItemFormModal
