import { ReactNode } from 'react'
import { Button, Card } from '@heroui/react'

export type EmptyStateCardProps = {
  title: string
  description: string
  icon?: ReactNode
  actionLabel?: string
  actionIcon?: ReactNode
  onAction?: () => void
  secondaryActionLabel?: string
  secondaryActionIcon?: ReactNode
  onSecondaryAction?: () => void
}

export function EmptyStateCard({
  title,
  description,
  icon,
  actionLabel,
  actionIcon,
  onAction,
  secondaryActionLabel,
  secondaryActionIcon,
  onSecondaryAction
}: EmptyStateCardProps) {
  const hasPrimary = Boolean(actionLabel && onAction)
  const hasSecondary = Boolean(secondaryActionLabel && onSecondaryAction)

  return (
    <Card className="empty-state-card" role="region" aria-label={title}>
      <Card.Content className="empty-state-content">
        {icon && <div className="empty-state-icon-box">{icon}</div>}
        <h3 className="empty-state-title">{title}</h3>
        <p className="empty-state-desc">{description}</p>
        {(hasPrimary || hasSecondary) && (
          <div className="empty-state-action-box">
            {hasPrimary && (
              <Button variant="primary" onPress={onAction}>
                {actionIcon}
                {actionLabel}
              </Button>
            )}
            {hasSecondary && (
              <Button variant="secondary" onPress={onSecondaryAction}>
                {secondaryActionIcon}
                {secondaryActionLabel}
              </Button>
            )}
          </div>
        )}
      </Card.Content>
    </Card>
  )
}
