import React from 'react';
import '../../styles/msTheme.css';

interface FormFieldGroupProps {
  title?: string;
  description?: string;
  children: React.ReactNode;
  className?: string;
}

const FormFieldGroup: React.FC<FormFieldGroupProps> = ({
  title,
  description,
  children,
  className = '',
}) => {
  return (
    <section
      className={`ms-theme ms-app overflow-hidden rounded-lg border border-ms-line bg-ms-page text-ms-ink ${className}`}
    >
      {(title || description) && (
        <div className="border-b border-ms-line px-5 py-4 sm:px-6">
          {title && (
            <h3 className="text-[18px] font-semibold leading-snug text-ms-ink">
              {title}
            </h3>
          )}
          {description && (
            <p className="mt-1 text-[15px] leading-snug text-ms-muted">
              {description}
            </p>
          )}
        </div>
      )}
      <div className="space-y-5 px-5 py-5 sm:space-y-4 sm:px-6 sm:py-6">{children}</div>
    </section>
  );
};

export default FormFieldGroup;
