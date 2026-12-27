/** On or off, and nothing in between. */
export default function Switch({ checked, onChange, label, disabled }) {
  return (
    <button
      type="button"
      role="switch"
      // ARIA wants "true" or "false": a 1 coming from a database leaves the switch without a state.
      aria-checked={!!checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      // The area that takes the tap is larger than the drawing: a finger is wider than 20 pixels.
      className={`relative h-5 w-9 shrink-0 before:absolute before:-inset-2 before:content-[''] rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${checked ? 'bg-emerald-500' : 'bg-ink-700'}`}
    >
      <span className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-onbrand transition-transform ${checked ? 'translate-x-4' : ''}`} />
    </button>
  );
}
