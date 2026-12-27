import React, { ChangeEvent } from 'react';
import { RefreshCw, Save } from 'lucide-react';
import { BTN_GHOST, BTN_PRIMARY, BTN_SECONDARY } from './formStyles';
import '../../styles/msTheme.css';

export function FormCheckboxOption({
  id,
  checked,
  onChange,
  title,
  description,
  disabled,
}: {
  id: string;
  checked: boolean;
  onChange: (e: ChangeEvent<HTMLInputElement>) => void;
  title: string;
  description?: string;
  disabled?: boolean;
}) {
  return (
    <label
      htmlFor={id}
      className={`ms-theme ms-app flex items-start gap-3 py-1 ${
        disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
      }`}
    >
      <input
        type="checkbox"
        id={id}
        checked={checked}
        onChange={onChange}
        disabled={disabled}
        className="mt-1 h-4 w-4 rounded border-ms-line text-ms-accent focus:ring-ms-accent"
      />
      <span className="min-w-0">
        <span className="block text-[16px] font-medium text-ms-ink">{title}</span>
        {description ? (
          <span className="mt-0.5 block text-[15px] leading-snug text-ms-muted">
            {description}
          </span>
        ) : null}
      </span>
    </label>
  );
}

export function FormRadioOption({
  id,
  name,
  checked,
  onChange,
  title,
  description,
}: {
  id: string;
  name: string;
  checked: boolean;
  onChange: () => void;
  title: string;
  description?: string;
}) {
  return (
    <label
      htmlFor={id}
      className="ms-theme ms-app flex cursor-pointer items-start gap-3 py-1"
    >
      <input
        type="radio"
        id={id}
        name={name}
        checked={checked}
        onChange={onChange}
        className="mt-1 h-4 w-4 border-ms-line text-ms-accent focus:ring-ms-accent"
      />
      <span className="min-w-0">
        <span className="block text-[16px] font-medium text-ms-ink">{title}</span>
        {description ? (
          <span className="mt-0.5 block text-[15px] leading-snug text-ms-muted">
            {description}
          </span>
        ) : null}
      </span>
    </label>
  );
}

export function FormNavBar({
  onBack,
  children,
}: {
  onBack?: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="ms-theme ms-app mobile-sticky-form-actions mt-8 flex flex-col gap-3 border-t border-ms-line pt-6 text-ms-ink sm:flex-row sm:items-center sm:justify-between max-lg:sticky max-lg:bottom-[calc(4rem+env(safe-area-inset-bottom,0px))] max-lg:z-30 max-lg:-mx-4 max-lg:bg-ms-page max-lg:px-4 max-lg:pb-3">
      {onBack ? (
        <button type="button" onClick={onBack} className={`${BTN_SECONDARY} w-full sm:w-auto`}>
          Back
        </button>
      ) : (
        <div className="hidden sm:block" />
      )}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">{children}</div>
    </div>
  );
}

export function FormActions({
  onCancel,
  cancelLabel = 'Cancel',
  submitLabel,
  loading,
  loadingLabel,
  disabled,
}: {
  onCancel?: () => void;
  cancelLabel?: string;
  submitLabel: string;
  loading?: boolean;
  loadingLabel?: string;
  disabled?: boolean;
}) {
  return (
    <FormNavBar>
      {onCancel ? (
        <button type="button" onClick={onCancel} className={`${BTN_SECONDARY} w-full sm:w-auto`}>
          {cancelLabel}
        </button>
      ) : null}
      <button
        type="submit"
        disabled={loading || disabled}
        className={`${BTN_PRIMARY} w-full sm:w-auto`}
      >
        {loading ? loadingLabel ?? 'Saving…' : submitLabel}
      </button>
    </FormNavBar>
  );
}

export function FormPageHeader({
  title,
  subtitle,
  isDraftSaved,
  onReset,
  resetLabel = 'Reset',
  onClose,
}: {
  title: string;
  subtitle?: string;
  isDraftSaved?: boolean;
  onReset?: () => void;
  resetLabel?: string;
  onClose?: () => void;
}) {
  return (
    <div className="ms-theme ms-app mb-6 flex flex-col gap-4 text-ms-ink sm:flex-row sm:items-start sm:justify-between">
      <div>
        <h1 className="ms-display text-[32px] sm:text-[36px]">
          {title}
        </h1>
        {subtitle ? (
          <p className="mt-2 text-[16px] leading-snug text-ms-muted">{subtitle}</p>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {isDraftSaved ? (
          <div className="flex items-center text-[15px] text-ms-muted">
            <Save className="mr-1 h-4 w-4" />
            Draft saved
          </div>
        ) : null}
        {onReset ? (
          <button type="button" onClick={onReset} className={BTN_GHOST} title="Clear form and start fresh">
            <RefreshCw className="h-4 w-4" />
            {resetLabel}
          </button>
        ) : null}
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 w-10 items-center justify-center rounded-md text-ms-muted transition-colors hover:bg-ms-sunk hover:text-ms-ink"
            aria-label="Close"
          >
            ×
          </button>
        ) : null}
      </div>
    </div>
  );
}
