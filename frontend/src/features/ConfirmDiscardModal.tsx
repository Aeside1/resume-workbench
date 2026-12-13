import { Button, Modal } from '@heroui/react'

export type ConfirmDiscardModalProps = {
  isOpen: boolean
  title?: string
  message: string
  confirmLabel?: string
  onClose: () => void
  onConfirm: () => void
}

/**
 * 统一的「放弃未保存修改」确认弹窗。
 * 替代浏览器原生 window.confirm，适配深浅色主题与键盘焦点管理。
 */
export function ConfirmDiscardModal({
  isOpen,
  title = '放弃未保存的修改',
  message,
  confirmLabel = '放弃修改',
  onClose,
  onConfirm
}: ConfirmDiscardModalProps) {
  if (!isOpen) return null

  return (
    <Modal.Root isOpen={isOpen} onOpenChange={(open) => !open && onClose()}>
      <Modal.Backdrop>
        <Modal.Container size="sm">
          <Modal.Dialog aria-label={title}>
            <Modal.Header>
              <Modal.Heading className="delete-title">{title}</Modal.Heading>
              <Modal.CloseTrigger aria-label="关闭弹窗" />
            </Modal.Header>

            <Modal.Body>
              <div className="delete-warning-box">
                <p className="delete-warning-text">{message}</p>
              </div>
            </Modal.Body>

            <Modal.Footer>
              <Button size="sm" variant="ghost" onPress={onClose}>
                继续编辑
              </Button>
              <Button size="sm" variant="danger" onPress={onConfirm}>
                {confirmLabel}
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal.Root>
  )
}
