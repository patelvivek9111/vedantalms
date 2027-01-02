export type ReportContentProps = {
  /** A private message can also lead to blocking the person. A discussion post can only be reported. */
  kind: 'message' | 'post';
  author?: { _id?: string; firstName?: string; lastName?: string } | null;
  html: string;
};

/** Report or block someone. Only the phone app has this for now: it replaces this file, see mobile/README.md. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export default function ReportContent(_props: ReportContentProps): JSX.Element | null {
  return null;
}
