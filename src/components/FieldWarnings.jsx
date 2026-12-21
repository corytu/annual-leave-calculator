const TIER_CLASSNAME = {
  incomplete: 'text-xs text-danger',
  error: 'text-xs text-danger',
}

export default function FieldWarnings({ warnings }) {
  if (warnings.length === 0) return null
  return warnings.map(w => (
    <p key={w.id} className={TIER_CLASSNAME[w.tier]}>{w.message}</p>
  ))
}
