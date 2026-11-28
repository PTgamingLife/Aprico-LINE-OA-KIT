import { useEffect, useState } from 'react';

/**
 * One build code. Once it is stored in the member's own GitHub the field turns into a ticked
 * line (the value itself cannot be read back; only its last four characters are remembered on
 * this phone). 「更改」 opens the field again: pasting a new value stores it over the old one.
 */
export default function KeyField({ label, value, saved, synced, hint, bad, onChange }) {
  const [editing, setEditing] = useState(false);
  // The new value reached GitHub: back to the ticked line.
  useEffect(() => {
    if (synced) setEditing(false);
  }, [synced]);

  if (saved && !editing && (!value || synced))
    return (
      <div className="key-saved">
        <span className="key-name">{label}</span>
        <span className="key-state">
          <b>✓ 已存下</b>
          {hint ? `（末四碼 ${hint}）` : ''}
          <button
            type="button"
            className="link"
            onClick={() => {
              setEditing(true);
              onChange('');
            }}
          >
            更改
          </button>
        </span>
      </div>
    );
  return (
    <label>
      {label}
      <input
        value={value}
        autoComplete="off"
        spellCheck={false}
        autoFocus={editing}
        className={bad ? 'bad' : ''}
        onChange={(e) => onChange(e.target.value)}
      />
      {bad && <small>格式不太對，請再複製一次。</small>}
      {!bad && value && !synced && <small>填對後會自動存下。</small>}
      {saved && editing && (
        <small>
          貼上新的就會蓋掉原本存的。
          <button
            type="button"
            className="link"
            onClick={() => {
              setEditing(false);
              onChange('');
            }}
          >
            不改了
          </button>
        </small>
      )}
    </label>
  );
}
