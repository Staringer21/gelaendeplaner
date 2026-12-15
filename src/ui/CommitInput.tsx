import { useState, type KeyboardEvent } from 'react';

interface Props {
  value: string;
  /** Called on Enter or blur when the text changed. Return false to reject (the field resets). */
  onCommit: (text: string) => boolean | void;
  label: string;
  placeholder?: string;
  inputMode?: 'text' | 'decimal';
  className?: string;
  disabled?: boolean;
  title?: string;
}

/**
 * Text field that edits locally and commits once (one undo step) on Enter or blur.
 * Esc restores the stored value. Remount with a `key` when the stored value changes.
 */
export function CommitInput({ value, onCommit, label, placeholder, inputMode = 'text', className, disabled, title }: Props) {
  const [text, setText] = useState(value);
  const commit = () => {
    if (text === value) return;
    if (onCommit(text) === false) setText(value);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') e.currentTarget.blur();
    if (e.key === 'Escape') {
      setText(value);
      const el = e.currentTarget;
      requestAnimationFrame(() => el.blur());
    }
  };
  return (
    <input
      className={className}
      aria-label={label}
      placeholder={placeholder}
      inputMode={inputMode}
      value={text}
      disabled={disabled}
      title={title}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={onKeyDown}
    />
  );
}
