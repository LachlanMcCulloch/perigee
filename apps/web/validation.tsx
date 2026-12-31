export function FieldError({ name, message }: { name: string, message?: string }) {
  return message ? <small className="field-error" role="alert" id={name + '-error'}>{message}</small> : null
}

export function authIssue(name: string, value: string) {
  const trimmed = value.trim()
  if (name === 'username') {
    if (!trimmed) return 'Enter your username.'
    if (/\s/.test(trimmed)) return 'Usernames cannot contain spaces.'
    if (trimmed.length > 128) return 'Use at most 128 characters.'
    if (!/^[a-z0-9][a-z0-9_.@-]*$/.test(trimmed.toLowerCase())) {
      return 'Start with a letter or number. Use A–Z, 0–9, dots, underscores, @ or hyphens.'
    }
  }
  if (name === 'password') {
    if (!value) return 'Enter your password.'
    const missing = 12 - value.length
    if (missing > 0) return `Use at least 12 characters. Add ${missing} more character${missing === 1 ? '' : 's'}.`
    if (value.length > 256) return 'Use at most 256 characters.'
  }
  if (name === 'bootstrapToken') {
    if (!trimmed) return 'Enter your bootstrap token.'
    if (trimmed.length > 512) return 'Check your token. It cannot exceed 512 characters.'
  }
  return ''
}
