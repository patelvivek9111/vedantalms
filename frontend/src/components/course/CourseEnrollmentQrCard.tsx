import React, { useCallback, useEffect, useRef, useState } from 'react';
import { getMemoryAuthToken, authFetchInit } from '../../utils/authToken';
import axios from 'axios';
import { QRCodeSVG } from 'qrcode.react';
import { Printer, QrCode, Loader2, AlertCircle, Copy } from 'lucide-react';
import { toast } from 'react-toastify';
import { API_URL, getAppPublicOrigin } from '../../config';
import { ms } from '../../styles/ms';

interface Props {
  courseId: string;
}

const CourseEnrollmentQrCard: React.FC<Props> = ({ courseId }) => {
  const [joinAbsoluteUrl, setJoinAbsoluteUrl] = useState<string | null>(null);
  const [joinCode, setJoinCode] = useState<string>('');
  const [courseTitle, setCourseTitle] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [joinCodeCopied, setJoinCodeCopied] = useState(false);
  const copyResetTimerRef = useRef<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const token = getMemoryAuthToken();
      const res = await axios.get(`${API_URL}/api/courses/${courseId}/enrollment-join-info`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.data?.success) {
        setError(res.data?.message || 'Could not load join link');
        return;
      }
      const origin = getAppPublicOrigin();
      const path = res.data.joinPath as string;
      const backendUrl = res.data.joinUrl as string;
      const absolute =
        typeof backendUrl === 'string' && /^https?:\/\//i.test(backendUrl)
          ? backendUrl
          : `${origin}${path.startsWith('/') ? path : `/${path}`}`;
      setJoinAbsoluteUrl(absolute);
      setJoinCode(typeof res.data.joinCode === 'string' ? res.data.joinCode : '');
      setCourseTitle(res.data.courseTitle || '');
    } catch (e: any) {
      setError(e.response?.data?.message || e.message || 'Failed to load QR');
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => {
    setJoinCodeCopied(false);
    if (copyResetTimerRef.current != null) {
      window.clearTimeout(copyResetTimerRef.current);
      copyResetTimerRef.current = null;
    }
  }, [joinCode]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    return () => {
      if (copyResetTimerRef.current != null) {
        window.clearTimeout(copyResetTimerRef.current);
      }
    };
  }, []);

  const copyJoinCode = async () => {
    if (!joinCode) return;
    try {
      await navigator.clipboard.writeText(joinCode);
      setJoinCodeCopied(true);
      if (copyResetTimerRef.current != null) {
        window.clearTimeout(copyResetTimerRef.current);
      }
      copyResetTimerRef.current = window.setTimeout(() => {
        setJoinCodeCopied(false);
        copyResetTimerRef.current = null;
      }, 1500);
    } catch {
      toast.error('Could not copy. Select the code and copy manually.');
    }
  };

  const handlePrint = () => {
    const prevTitle = document.title;
    document.title = '\u200b';
    let restored = false;
    const restoreTitle = () => {
      if (restored) return;
      restored = true;
      document.title = prevTitle;
    };
    window.addEventListener('afterprint', restoreTitle, { once: true });
    window.setTimeout(restoreTitle, 60_000);
    window.requestAnimationFrame(() => {
      window.print();
    });
  };

  return (
    <>
      <style>{`
        @media print {
          @page {
            margin: 0;
            size: auto;
          }
          html, body {
            height: 100%;
            margin: 0 !important;
            padding: 0 !important;
          }
          body * { visibility: hidden; }
          #course-enrollment-qr-print,
          #course-enrollment-qr-print * { visibility: visible; }
          #course-enrollment-qr-print {
            position: fixed;
            inset: 0;
            width: 100vw;
            min-height: 100vh;
            box-sizing: border-box;
            margin: 0;
            padding: 12mm 10mm;
            display: flex !important;
            flex-direction: column !important;
            align-items: center;
            justify-content: center;
            background: linear-gradient(160deg, #eef2ff 0%, #f8fafc 38%, #ffffff 72%) !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          #course-enrollment-qr-print .qr-print-poster {
            flex: none !important;
            width: 100%;
            max-width: 148mm;
            margin: 0 auto;
            padding: 11mm 12mm 12mm;
            background: #ffffff !important;
            border-radius: 3.5mm;
            border: 0.3mm solid #e2e8f0 !important;
            box-shadow: 0 2mm 6mm rgba(15, 23, 42, 0.07) !important;
            box-sizing: border-box;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          #course-enrollment-qr-print .qr-print-body {
            margin-top: 0 !important;
            padding-top: 0 !important;
          }
          #course-enrollment-qr-print .qr-print-poster-accent {
            position: static !important;
            inset: auto !important;
            display: block !important;
            height: 1.25mm;
            width: 100%;
            max-width: 28mm;
            margin: 0 auto 7mm;
            border-radius: 1mm;
            background: linear-gradient(90deg, rgb(var(--brand-600)), rgb(var(--brand-secondary-500))) !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          #course-enrollment-qr-print .qr-print-kicker {
            font-size: 8.5pt !important;
            letter-spacing: 0.24em !important;
            text-transform: uppercase !important;
            font-weight: 600 !important;
            color: #64748b !important;
            margin: 0 0 3.5mm 0 !important;
            text-align: center !important;
          }
          #course-enrollment-qr-print .qr-print-course-title {
            font-size: 17pt !important;
            font-weight: 700 !important;
            letter-spacing: -0.03em !important;
            line-height: 1.28 !important;
            color: #0f172a !important;
            margin: 0 0 4mm 0 !important;
            text-align: center !important;
            max-width: 100%;
          }
          #course-enrollment-qr-print .qr-print-hint {
            font-size: 9.5pt !important;
            line-height: 1.45 !important;
            color: #475569 !important;
            margin: 0 auto 4mm !important;
            text-align: center !important;
            max-width: 118mm;
            font-weight: 400 !important;
          }
          #course-enrollment-qr-print .qr-print-join-code-block {
            margin: 0 auto 5mm !important;
            text-align: center !important;
            max-width: 118mm;
          }
          #course-enrollment-qr-print .qr-print-join-code-label {
            font-size: 8pt !important;
            letter-spacing: 0.2em !important;
            text-transform: uppercase !important;
            font-weight: 600 !important;
            color: #64748b !important;
            margin: 0 0 1.5mm 0 !important;
          }
          #course-enrollment-qr-print .qr-print-join-code-value {
            font-size: 16pt !important;
            font-weight: 700 !important;
            letter-spacing: 0.18em !important;
            font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace !important;
            color: #0f172a !important;
            padding: 2.5mm 4mm !important;
            border: 0.35mm solid #e2e8f0 !important;
            border-radius: 2mm !important;
            background: #f8fafc !important;
            display: inline-block !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          #course-enrollment-qr-print .qr-print-qr-wrap {
            display: flex !important;
            justify-content: center !important;
            margin: 0 !important;
            padding: 4.5mm !important;
            background: #fafafa !important;
            border: 0.3mm solid #e2e8f0 !important;
            border-radius: 2.5mm !important;
            box-sizing: border-box;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          #course-enrollment-qr-print .qr-print-qr-wrap svg {
            display: block !important;
            width: 46mm !important;
            height: 46mm !important;
          }
          #course-enrollment-qr-print .print-hide-when-printing {
            display: none !important;
          }
        }
      `}</style>
      <section className={`${ms.sheet} p-5 sm:p-6`}>
        <div className="mb-2 flex items-center gap-2 text-[21px] font-semibold">
          <QrCode className="h-5 w-5 text-ms-accent" aria-hidden />
          Course join QR
        </div>
        <p className="mb-5 max-w-[68ch] text-[16px] leading-snug text-ms-muted">
          Students use Join with QR on their dashboard, scan the QR, or enter the 8-character join code.
          When there is space, they wait for the instructor to approve enrollment. If the course is full,
          they join the waitlist the same way as the catalog.
        </p>
        {loading && (
          <div className="flex items-center gap-2 text-[16px] text-ms-muted" role="status">
            <Loader2 className="h-5 w-5 animate-spin motion-reduce:animate-none" />
            Loading…
          </div>
        )}
        {error && !loading && (
          <div role="alert" className="flex items-start gap-2 text-[16px] text-red-700 dark:text-red-300">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
            <div>
              <div>{error}</div>
              <button type="button" onClick={load} className={`${ms.btnSecondary} mt-3 !px-4 !py-2.5`}>
                Try again
              </button>
            </div>
          </div>
        )}
        {joinAbsoluteUrl && !loading && !error && (
          <div id="course-enrollment-qr-print" className="flex flex-col gap-4">
            <div className="qr-print-poster">
              <div className="qr-print-poster-accent hidden" aria-hidden />
              <div className="qr-print-body flex flex-col gap-6 sm:flex-row sm:items-start">
                <div className="qr-print-qr-wrap flex shrink-0 justify-center rounded-md border border-ms-line bg-white p-3">
                  <QRCodeSVG value={joinAbsoluteUrl} size={180} level="M" includeMargin />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="qr-print-kicker hidden text-[15px] text-ms-muted print:block">Join this course</p>
                  <h2 className="qr-print-course-title text-[22px] font-semibold leading-snug">{courseTitle}</h2>
                  <p className="qr-print-hint mt-2 hidden max-w-[52ch] text-[16px] leading-snug text-ms-muted print:block">
                    Scan the QR or enter the join code in the app. If there is space, wait for your instructor to approve
                    your enrollment. If the class is full, you&apos;ll be placed on the waitlist.
                  </p>
                  {joinCode ? (
                    <div className="qr-print-join-code-block mt-4">
                      <p className="qr-print-join-code-label text-[15px] text-ms-muted">Join code</p>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <span className="qr-print-join-code-value inline-block rounded-md border border-ms-line bg-ms-sunk px-3 py-2 font-mono text-[20px] font-semibold tracking-[0.16em]">
                          {joinCode}
                        </span>
                        <button
                          type="button"
                          onClick={() => void copyJoinCode()}
                          className={`print-hide-when-printing ${ms.btnSecondary} gap-1.5 !px-3 !py-2.5`}
                        >
                          <Copy className="h-4 w-4" aria-hidden />
                          {joinCodeCopied ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="print-hide-when-printing">
              <button type="button" onClick={handlePrint} className={`${ms.btnSecondary} gap-2 !px-4 !py-2.5`}>
                <Printer className="h-4 w-4" aria-hidden />
                Print
              </button>
            </div>
          </div>
        )}
      </section>
    </>
  );
};

export default CourseEnrollmentQrCard;
