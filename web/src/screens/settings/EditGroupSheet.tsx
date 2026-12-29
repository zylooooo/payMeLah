import { useId, useState } from 'react'
import { Card } from '../../components/Card'
import { InlineAlert } from '../../components/InlineAlert'
import { Sheet } from '../../components/Sheet'
import { isMockEnv, useMainButton, useSecondaryButton } from '../../lib/telegram'

/** Rename a group / change its description (owner and admins; PATCH /api/groups/{id}). */
export function EditGroupSheet(props: {
  name: string
  description: string | null
  saving: boolean
  error: string | null
  onSave: (patch: { name?: string; description?: string }) => void
  onClose: () => void
}) {
  const ids = { name: useId(), description: useId(), nameError: useId() }
  // As opened: a refetch may change the props, and an untouched field must not overwrite someone else's edit.
  const [opened] = useState(() => ({ name: props.name, description: props.description ?? '' }))
  const [name, setName] = useState(opened.name)
  const [description, setDescription] = useState(opened.description)
  const patch: { name?: string; description?: string } = {}
  if (name.trim() !== opened.name.trim()) patch.name = name.trim()
  if (description.trim() !== opened.description.trim()) patch.description = description.trim()
  const changed = Object.keys(patch).length > 0
  const valid = name.trim().length > 0

  useSecondaryButton({ text: 'Cancel', onClick: props.onClose })
  useMainButton({
    text: 'Save',
    enabled: valid && changed,
    loading: props.saving,
    onClick: () => props.onSave(patch),
  })

  return (
    <Sheet
      open
      withButtons
      title="Edit group"
      onOpenChange={(open) => {
        if (!open) props.onClose()
      }}
    >
      <Card className="divide-y divide-separator">
        <div className="px-4 py-3">
          <label htmlFor={ids.name} className="block text-footnote text-subtitle">
            Group name
          </label>
          <input
            id={ids.name}
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={255}
            autoComplete="off"
            aria-invalid={!valid}
            aria-describedby={valid ? undefined : ids.nameError}
            className="mt-1 min-h-6 w-full bg-transparent text-body outline-none"
          />
        </div>
        <div className="px-4 py-3">
          <label htmlFor={ids.description} className="block text-footnote text-subtitle">
            Description (optional)
          </label>
          <textarea
            id={ids.description}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={1000}
            rows={2}
            className="mt-1 w-full resize-none bg-transparent text-body outline-none"
          />
        </div>
      </Card>
      {/* always mounted so aria-live announces; empty = no height */}
      <p id={ids.nameError} aria-live="polite" className={valid ? undefined : 'mt-2 px-4 text-footnote text-destructive'}>
        {valid ? '' : 'Give the group a name.'}
      </p>
      {props.error && <InlineAlert className="mt-2">{props.error}</InlineAlert>}
      {/* The mock bottom bar overlays the page; Telegram's real MainButton sits outside it. */}
      {isMockEnv() && <div aria-hidden className="h-16" />}
    </Sheet>
  )
}
