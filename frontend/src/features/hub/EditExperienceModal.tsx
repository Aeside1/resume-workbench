import { FormEvent, useEffect, useState } from 'react'
import {
  Alert,
  Button,
  Input,
  Label,
  ListBox,
  ListBoxItem,
  Modal,
  Select,
  TextArea
} from '@heroui/react'
import { Building2, ChevronDown, FolderKanban } from 'lucide-react'
import type { ExperienceGroup } from '../../api'

export type EditExperienceDraft = {
  name: string
  type: 'internship' | 'project'
  organization: string
  start_date: string
  end_date: string
  description: string
}

export type EditExperienceModalProps = {
  isOpen: boolean
  group: ExperienceGroup | null
  onClose: () => void
  onSubmit: (draft: EditExperienceDraft) => Promise<void> | void
}

const defaultDraft: EditExperienceDraft = {
  name: '',
  type: 'project',
  organization: '',
  start_date: '',
  end_date: '',
  description: ''
}

const FORM_ID = 'edit-experience-modal-form'

export function EditExperienceModal({
  isOpen,
  group,
  onClose,
  onSubmit
}: EditExperienceModalProps) {
  const [draft, setDraft] = useState<EditExperienceDraft>(defaultDraft)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (group) {
      setDraft({
        name: group.name || '',
        type: group.type || 'project',
        organization: group.organization || '',
        start_date: group.start_date || '',
        end_date: group.end_date || '',
        description: group.description || ''
      })
      setError('')
    }
  }, [group, isOpen])

  if (!isOpen || !group) return null

  const handleClose = () => {
    setError('')
    onClose()
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    const trimmedName = draft.name.trim()
    if (!trimmedName || submitting) return

    setSubmitting(true)
    setError('')
    try {
      await onSubmit({
        ...draft,
        name: trimmedName,
        organization: draft.organization.trim(),
        description: draft.description.trim()
      })
      onClose()
    } catch (err) {
      setError((err as Error).message || '修改失败，请稍后重试')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal.Root isOpen={isOpen} onOpenChange={(open) => !open && handleClose()}>
      <Modal.Backdrop>
        <Modal.Container size="md" scroll="inside">
          <Modal.Dialog aria-label="编辑经历分组">
            <Modal.Header>
              <Modal.Heading>编辑经历分组</Modal.Heading>
              <Modal.CloseTrigger aria-label="关闭弹窗" />
            </Modal.Header>

            <Modal.Body>
              <form id={FORM_ID} onSubmit={(e) => void handleSubmit(e)} className="modal-scroll-body">
                {error && (
                  <Alert status="danger" role="alert">
                    <Alert.Indicator />
                    <Alert.Content>
                      <Alert.Description>{error}</Alert.Description>
                    </Alert.Content>
                  </Alert>
                )}

                <div className="field">
                  <Label htmlFor="edit-experience-name">经历名称</Label>
                  <Input
                    id="edit-experience-name"
                    value={draft.name}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                    placeholder="例如：微信支付营销平台实习"
                    required
                  />
                </div>

                <div className="field">
                  <Label htmlFor="edit-experience-type">类型</Label>
                  <Select
                    id="edit-experience-type"
                    aria-label="类型"
                    selectedKey={draft.type}
                    onSelectionChange={(key) =>
                      setDraft({ ...draft, type: String(key) as EditExperienceDraft['type'] })
                    }
                  >
                    <Select.Trigger>
                      <Select.Value />
                      <Select.Indicator>
                        <ChevronDown size={16} aria-hidden="true" />
                      </Select.Indicator>
                    </Select.Trigger>
                    <Select.Popover className="experience-type-popover">
                      <ListBox>
                        <ListBoxItem id="internship" textValue="实习经历">
                          <Building2 size={14} aria-hidden="true" />
                          <span>实习经历</span>
                        </ListBoxItem>
                        <ListBoxItem id="project" textValue="项目经历">
                          <FolderKanban size={14} aria-hidden="true" />
                          <span>项目经历</span>
                        </ListBoxItem>
                      </ListBox>
                    </Select.Popover>
                  </Select>
                </div>

                <div className="field">
                  <Label htmlFor="edit-experience-organization">组织或项目归属</Label>
                  <Input
                    id="edit-experience-organization"
                    value={draft.organization}
                    onChange={(e) => setDraft({ ...draft, organization: e.target.value })}
                    placeholder="例如：腾讯科技 / 微信支付业务线"
                  />
                </div>

                <div className="date-row">
                  <div className="field">
                    <Label htmlFor="edit-experience-start">开始日期</Label>
                    <Input
                      id="edit-experience-start"
                      type="date"
                      value={draft.start_date}
                      onChange={(e) => setDraft({ ...draft, start_date: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <Label htmlFor="edit-experience-end">结束日期</Label>
                    <Input
                      id="edit-experience-end"
                      type="date"
                      value={draft.end_date}
                      onChange={(e) => setDraft({ ...draft, end_date: e.target.value })}
                    />
                  </div>
                </div>

                <div className="field">
                  <Label htmlFor="edit-experience-description">整体说明</Label>
                  <TextArea
                    id="edit-experience-description"
                    value={draft.description}
                    onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                    placeholder="简述该经历的业务背景、你的核心职责与关键成果..."
                    rows={3}
                  />
                </div>
              </form>
            </Modal.Body>

            <Modal.Footer>
              <Button
                type="button"
                variant="ghost"
                onPress={handleClose}
                isDisabled={submitting}
              >
                取消
              </Button>
              <Button
                type="submit"
                form={FORM_ID}
                variant="primary"
                isDisabled={submitting || !draft.name.trim()}
              >
                {submitting ? '保存中...' : '保存修改'}
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal.Root>
  )
}
