import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { toast } from 'sonner'

interface Props {
  value: string
  label?: string
  className?: string
  disabled?: boolean
}

export function CopyButton({ value, label, className = 'btn-ghost', disabled }: Props) {
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      toast.success('Copied to clipboard')
      setTimeout(() => setCopied(false), 1500)
    } catch {
      toast.error('Could not copy. Select the text and copy it manually.')
    }
  }

  return (
    <button type="button" onClick={() => void copy()} disabled={disabled} className={className} aria-label={label ?? 'Copy'}>
      {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
      {label}
    </button>
  )
}
