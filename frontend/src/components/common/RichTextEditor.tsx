import React, { useMemo, useRef } from 'react';
import { Editor } from '@tinymce/tinymce-react';
import { sanitizeRichHtml } from '../../utils/richHtml';
import '../../styles/msTheme.css';

interface RichTextEditorProps {
  content: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  height?: number;
  id?: string;
  /** Polished toolbar for discussion/message composers */
  variant?: 'default' | 'composer';
}

const base = import.meta.env.BASE_URL ?? '/';
const courseHtmlSharedCss = `${base.endsWith('/') ? base : `${base}/`}course-html-shared.css`;

function useIsMobileEditor() {
  return useMemo(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(max-width: 1023px)').matches;
  }, []);
}

const DESKTOP_TOOLBAR =
  'undo redo | formatselect | bold italic underline backcolor | ' +
  'alignleft aligncenter alignright alignjustify | ' +
  'bullist numlist outdent indent | removeformat | help';

const MOBILE_TOOLBAR =
  'bold italic underline | bullist numlist | link | removeformat';

const COMPOSER_TOOLBAR =
  'undo redo | bold italic underline strikethrough | bullist numlist blockquote | link | removeformat';

function looksLikeHtml(value: string) {
  return /<\/?[a-z][\s\S]*>/i.test(value);
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function toEditorHtml(value: string) {
  if (!value) return '';
  if (looksLikeHtml(value)) return sanitizeRichHtml(value);
  return escapeHtml(value).replace(/\n/g, '<br>');
}

function VisualRichTextEditor({
  content,
  onChange,
  placeholder,
  className,
  height,
  id,
}: RichTextEditorProps & { height: number }) {
  const editorRef = useRef<HTMLDivElement>(null);
  const lastEmitted = useRef(content);
  const label = placeholder || 'Discussion rich text editor';

  React.useLayoutEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    if (content === lastEmitted.current && editor.innerHTML) return;
    const next = toEditorHtml(content);
    if (editor.innerHTML !== next) editor.innerHTML = next;
    lastEmitted.current = content;
  }, [content]);

  const emit = () => {
    const editor = editorRef.current;
    if (!editor) return;
    const html = editor.innerHTML;
    lastEmitted.current = html;
    onChange(html);
  };

  const run = (command: string) => {
    editorRef.current?.focus();
    document.execCommand(command);
    emit();
  };

  const empty = !content || content === '<br>' || content === '<p><br></p>';

  return (
    <div className={`ms-theme ms-app overflow-hidden rounded-md border border-ms-line bg-ms-page text-ms-ink ${className || ''}`}>
      <div className="flex flex-wrap gap-1 border-b border-ms-line px-2 py-1.5">
        {[
          { command: 'bold', label: 'Bold' },
          { command: 'italic', label: 'Italic' },
          { command: 'underline', label: 'Underline' },
          { command: 'insertUnorderedList', label: 'Bulleted list' },
          { command: 'insertOrderedList', label: 'Numbered list' },
        ].map(({ command, label: buttonLabel }) => (
          <button
            key={command}
            type="button"
            className="inline-flex min-h-[36px] items-center justify-center rounded-md px-2.5 text-[15px] font-medium text-ms-ink hover:bg-ms-sunk"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => run(command)}
          >
            {buttonLabel}
          </button>
        ))}
      </div>
      <div className="relative">
        {empty ? (
          <span className="pointer-events-none absolute left-3 top-3 text-[16px] text-ms-muted">
            {placeholder || 'Write something...'}
          </span>
        ) : null}
        <div
          ref={editorRef}
          id={id}
          role="textbox"
          aria-multiline="true"
          aria-label={label}
          contentEditable
          suppressContentEditableWarning
          onInput={emit}
          onBlur={emit}
          className="course-page-body min-h-[inherit] w-full px-3 py-3 leading-relaxed text-ms-ink outline-none"
          style={{ minHeight: height, fontSize: 16 }}
        />
      </div>
    </div>
  );
}

const RichTextEditor: React.FC<RichTextEditorProps> = ({
  content,
  onChange,
  placeholder,
  className,
  height,
  id,
  variant = 'default',
}) => {
  const isMobile = useIsMobileEditor();
  const isComposer = variant === 'composer';
  const editorHeight = height ?? (isMobile ? 180 : 200);
  const toolbar = isComposer
    ? COMPOSER_TOOLBAR
    : isMobile
      ? MOBILE_TOOLBAR
      : DESKTOP_TOOLBAR;

  const tinymceApiKey = import.meta.env.VITE_TINYMCE_API_KEY as string | undefined;
  const usePlainEditor =
    typeof window !== 'undefined' && window.localStorage.getItem('lms:e2e:plain-editor') === '1';

  if (usePlainEditor) {
    return (
      <textarea
        id={id}
        aria-label={placeholder || 'Discussion rich text editor'}
        value={content}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder || 'Write something...'}
        className={`ms-theme ms-app w-full rounded-md border border-ms-line bg-ms-page p-3 text-[16px] text-ms-ink outline-none focus:border-ms-accent focus:ring-1 focus:ring-ms-accent ${className || ''}`}
        style={{ minHeight: editorHeight }}
      />
    );
  }

  if (!tinymceApiKey) {
    return (
      <VisualRichTextEditor
        content={content}
        onChange={onChange}
        placeholder={placeholder}
        className={className}
        height={editorHeight}
        id={id}
      />
    );
  }

  const editor = (
    <Editor
      apiKey={tinymceApiKey}
      value={content}
      onEditorChange={onChange}
      id={id}
      init={{
        height: editorHeight,
        width: '100%',
        autoresize_bottom_margin: 0,
        menubar: false,
        branding: false,
        promotion: false,
        statusbar: !isComposer,
        resize: isComposer ? false : true,
        mobile: {
          theme: 'silver',
          plugins: isComposer ? ['lists', 'link', 'autolink'] : ['lists', 'link'],
          toolbar,
        },
        plugins: isComposer
          ? ['lists', 'link', 'autolink', 'wordcount']
          : [
              'advlist', 'autolink', 'lists', 'link', 'image', 'charmap', 'preview', 'anchor',
              'searchreplace', 'visualblocks', 'code', 'fullscreen',
              'insertdatetime', 'media', 'table', 'help', 'wordcount',
            ],
        toolbar,
        toolbar_mode: isMobile || isComposer ? 'scrolling' : 'wrap',
        toolbar_sticky: isComposer,
        placeholder: placeholder || 'Write something...',
        content_css: [courseHtmlSharedCss],
        content_style:
          'body { margin: 10px 12px; font-size: 16px; line-height: 1.55; color: #0f172a; }',
        link_default_target: '_blank',
        link_assume_external_targets: true,
      }}
      textareaName="content"
      className={className}
    />
  );

  if (isComposer) {
    return <div className="rich-text-editor--composer w-full min-w-0 max-w-full">{editor}</div>;
  }

  return editor;
};

export default RichTextEditor;
