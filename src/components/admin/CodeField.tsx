export function CodeField() {
  return (
    <div>
      <label htmlFor="code" className="label">
        6-digit code
      </label>
      <input
        id="code"
        name="code"
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={7}
        required
        className="input text-center text-lg tracking-[0.3em]"
      />
    </div>
  );
}
