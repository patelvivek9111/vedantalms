import React, { useState, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { ContactInquiryModal } from '../components/modals/ContactInquiryModal';
import { ms } from '../styles/ms';
import '../styles/msTheme.css';
import { CourseSheet } from './landing/CourseSheet';
import { SameOnEveryScreenSample, TeacherTodoSample } from './landing/AboutSamples';
import { TranscriptSheet } from './landing/TranscriptSheet';
import { useLandingMotion } from './landing/useLandingMotion';

const logoSrc = () => `${import.meta.env.BASE_URL}assets/Vedanta_logo.png`;

const NAV = [
  { label: 'Home', to: '#top' },
  { label: 'Features', to: '#features' },
  { label: 'About', to: '#about' },
  { label: 'Catalog', to: '/catalog' },
  { label: 'Help', to: '/help' },
] as const;

const features = [
  {
    title: 'Courses & modules',
    description: 'Put pages and media into modules, so a class can follow the course from start to finish.',
  },
  {
    title: 'Assignments & grading',
    description: 'Set work, collect it and give feedback. Teachers and TAs can both grade.',
  },
  {
    title: 'Gradebook & progress',
    description: 'Teachers see the whole class. Students see their own marks and progress.',
  },
  {
    title: 'Discussions',
    description: 'Class conversations stay with the course they belong to, not in email.',
  },
  {
    title: 'Calendar',
    description: 'Deadlines and events for every course in one schedule.',
  },
  {
    title: 'People & groups',
    description: 'Class lists, roles and group spaces for each course.',
  },
  {
    title: 'Roles & access',
    description: 'Students, teachers and admins each see only what their role needs.',
  },
] as const;

const registrarTasks = ['Terms', 'Enrollments', 'Grade finalization', 'Transcripts', 'CSV import and export for your SIS'] as const;

/** Uses the same alphabet as real join codes, which leave out 0, 1, I and O. */
const SAMPLE_JOIN_CODE = 'K7RM2QXP';

function LogoMark({ className = '' }: { className?: string }) {
  return (
    <img
      src={logoSrc()}
      alt="MySl8te"
      className={`block shrink-0 object-contain object-center ${className}`}
      width={200}
      height={64}
      decoding="async"
    />
  );
}

const LandingPage: React.FC = () => {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  useLandingMotion(rootRef);

  const closeMobile = useCallback(() => setMobileNavOpen(false), []);
  const openContact = useCallback(() => {
    setContactOpen(true);
    setMobileNavOpen(false);
  }, []);

  const navLinkClass =
    'rounded-md px-3.5 py-2 text-[16px] font-medium text-ms-on-field-muted transition-colors hover:text-ms-on-field';

  const footerLinkClass =
    '-mx-1 block rounded-md px-1 py-1.5 text-[16px] text-ms-on-field-muted transition-colors hover:text-ms-on-field';

  const footerHeadingClass = 'text-[16px] font-semibold text-ms-on-field';

  return (
    <div
      id="top"
      ref={rootRef}
      className="ms-theme relative flex min-h-0 flex-1 flex-col scroll-smooth bg-ms-page text-ms-ink"
    >
      {/* Nav */}
      <header className="ms-field sticky top-0 z-50 shrink-0 bg-ms-field text-ms-on-field">
        <div className={`${ms.container} relative flex items-center justify-between gap-4 py-4`}>
          <Link
            to="/"
            className="relative z-10 flex min-h-10 shrink-0 items-center gap-3 py-1 pr-2"
            onClick={closeMobile}
            aria-label="MySl8te home"
          >
            <LogoMark className="h-10 w-auto max-w-[3rem]" />
            <span className="mysl8te-wordmark hidden text-[20px] lg:inline">MYSL8TE</span>
          </Link>

          <Link
            to="/"
            className="absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 px-2 py-2 lg:hidden"
            onClick={closeMobile}
            aria-label="MySl8te home"
          >
            <span className="mysl8te-wordmark text-[18px]">MYSL8TE</span>
          </Link>

          <nav className="hidden items-center gap-2 lg:flex" aria-label="Primary">
            {NAV.map((item) =>
              item.to.startsWith('#') ? (
                <a key={item.label} href={item.to} className={navLinkClass}>
                  {item.label}
                </a>
              ) : (
                <Link key={item.label} to={item.to} className={navLinkClass}>
                  {item.label}
                </Link>
              )
            )}
          </nav>

          <div className="flex items-center gap-2">
            <button type="button" onClick={openContact} className={`${ms.btnOnField} hidden sm:inline-flex`}>
              Contact
            </button>
            <button
              type="button"
              className="relative z-10 inline-flex rounded-md p-2 text-ms-on-field hover:bg-ms-field-line/60 lg:hidden"
              aria-expanded={mobileNavOpen}
              aria-label={mobileNavOpen ? 'Close menu' : 'Open menu'}
              onClick={() => setMobileNavOpen((o) => !o)}
            >
              {mobileNavOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
            </button>
          </div>
        </div>

        {mobileNavOpen && (
          <div className="border-t border-ms-field-line px-5 pb-5 pt-3 sm:px-8 lg:hidden">
            <nav className="flex flex-col gap-1" aria-label="Mobile">
              {NAV.map((item) =>
                item.to.startsWith('#') ? (
                  <a key={item.label} href={item.to} className={`${navLinkClass} -mx-3.5`} onClick={closeMobile}>
                    {item.label}
                  </a>
                ) : (
                  <Link key={item.label} to={item.to} className={`${navLinkClass} -mx-3.5`} onClick={closeMobile}>
                    {item.label}
                  </Link>
                )
              )}
              <button type="button" className={`${ms.btnGilt} mt-3`} onClick={openContact}>
                Contact
              </button>
            </nav>
          </div>
        )}
      </header>

      <main className="flex min-h-0 flex-1 flex-col">
        {/* The sheet is the same colour as the page below, so it runs straight into it. */}
        <section className="ms-field bg-ms-field pt-10 text-ms-on-field sm:pt-14">
          <div className={ms.container}>
            <div className="grid gap-x-12 gap-y-7 lg:grid-cols-[1fr_340px] lg:items-end">
              <h1 className={ms.h1}>Courses, grades and student records in one place</h1>
              <div>
                <p className="text-[18px] leading-[1.5] text-ms-on-field-muted">
                  For schools and colleges. Teachers run their courses, students see where they stand, and the registrar keeps the records.
                </p>
                <button type="button" onClick={openContact} className={`${ms.btnGilt} mt-6`}>
                  Contact
                </button>
              </div>
            </div>
            <div className="-mx-5 mt-10 sm:mx-0 sm:mt-14">
              <CourseSheet />
            </div>
          </div>
        </section>

        {/* Features */}
        <section id="features" className={`${ms.section} scroll-mt-16`}>
          <div className={`${ms.container} grid gap-x-16 gap-y-12 lg:grid-cols-12`}>
            <div className="lg:col-span-5">
              <div className="lg:sticky lg:top-32">
                <h2 className={ms.h2}>Built for real classrooms</h2>
                <p className={`${ms.lead} mt-5 max-w-[34ch]`}>Everything listed here is in the product today.</p>
              </div>
            </div>
            <dl className="lg:col-span-7">
              {features.map(({ title, description }) => (
                <div
                  key={title}
                  className="grid gap-x-8 gap-y-1 border-b border-ms-line py-5 first:pt-0 last:border-0 last:pb-0 sm:grid-cols-[13rem_1fr]"
                >
                  <dt className={ms.h3}>{title}</dt>
                  <dd className={ms.body}>{description}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* Enrollment */}
        <section className={`${ms.section} overflow-hidden bg-ms-sunk`}>
          <div className={ms.container}>
            <h2 className={`${ms.h2} max-w-[16ch]`}>Students join a class with a code</h2>
            <div className="mt-10 flex flex-wrap items-center justify-between gap-x-12 gap-y-8 sm:mt-14">
              <p
                data-code
                aria-label={`Sample join code ${SAMPLE_JOIN_CODE}`}
                className="ms-display flex whitespace-nowrap text-[min(21vw,170px)] lg:text-[min(16.5vw,238px)] !leading-[0.8] !tracking-[0.01em] text-ms-accent"
              >
                {[...SAMPLE_JOIN_CODE].map((char, i) => (
                  <span key={i} data-code-char aria-hidden className={i === 4 ? 'ml-[0.18em]' : ''}>
                    {char}
                  </span>
                ))}
              </p>
              <div className="bg-white p-3">
                <QRCodeSVG value={window.location.origin} size={148} level="M" fgColor="#0b3b48" aria-label="Sample QR code" />
              </div>
            </div>
            <div className="mt-12 grid gap-x-16 gap-y-8 sm:mt-16 md:grid-cols-3">
              <div>
                <h3 className={ms.h3}>Enrollment codes & QR</h3>
                <p className={`${ms.body} mt-1.5`}>
                  Teachers share an 8-character code or a QR. Students ask to join, and the teacher approves or denies.
                </p>
              </div>
              <div>
                <h3 className={ms.h3}>Catalog & enrollment</h3>
                <p className={`${ms.body} mt-1.5`}>
                  Students browse the catalog and enroll while there is room. When a section is full, they join the waitlist.
                </p>
              </div>
              <div>
                <h3 className={ms.h3}>Flexible enrollment</h3>
                <p className={`${ms.body} mt-1.5`}>
                  Open a course in the catalog, share its code, or do both.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Registrar Office */}
        <section data-sheet-area className="overflow-hidden">
          <div className={`${ms.container} grid gap-x-16 lg:grid-cols-2`}>
            <div className="py-20 sm:py-28 lg:self-center">
              <h2 className={ms.h2}>The Registrar Office keeps the record</h2>
              <p className={`${ms.lead} mt-5 max-w-[42ch]`}>
                Final grades go from the class to the student&rsquo;s transcript. The office handles:
              </p>
              <ul className="mt-6 space-y-2 text-[21px] font-medium">
                {registrarTasks.map((task) => (
                  <li key={task}>{task}</li>
                ))}
              </ul>
            </div>
            <div className="-mx-5 bg-ms-field px-5 pt-14 sm:-mx-8 sm:px-14 sm:pt-20 lg:mx-0 lg:-mr-[max(2rem,calc((100vw-1240px)/2+2rem))] lg:pr-[max(4rem,calc((100vw-1240px)/2+2rem))]">
              <TranscriptSheet />
            </div>
          </div>
        </section>

        {/* About */}
        <section id="about" className={`${ms.section} scroll-mt-16 bg-ms-sunk`}>
          <div className={ms.container}>
            <h2 className={ms.h2}>
              About <span className="mysl8te-wordmark whitespace-nowrap text-[0.8em]">MYSL8TE</span>
            </h2>
            <p className="mt-6 max-w-[46ch] text-pretty text-[clamp(21px,2vw,27px)] font-medium leading-[1.4]">
              Lessons, conversations, grades and schedules stay together, and teachers stay in control of who joins
              their class.
            </p>
            {/* Rows are shared, so both samples end on one line and both captions start on one line. */}
            <div className="mt-12 grid gap-x-12 gap-y-6 sm:mt-14 lg:grid-cols-2 lg:grid-rows-[1fr_auto]">
              <TeacherTodoSample />
              <div className="mb-8 max-w-[46ch] lg:order-3 lg:mb-0">
                <h3 className={ms.h3}>To-do for teachers</h3>
                <p className={`${ms.body} mt-1.5`}>
                  Work to grade and enrollment requests show up in one list, where teachers already work.
                </p>
              </div>
              <SameOnEveryScreenSample />
              <div className="max-w-[46ch] lg:order-4">
                <h3 className={ms.h3}>Student experience</h3>
                <p className={`${ms.body} mt-1.5`}>
                  The dashboard, course home, modules and discussions work the same way on a phone and a computer.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Contact + footer */}
        <div className="ms-field bg-ms-field text-ms-on-field">
          <section className={`${ms.container} grid items-center gap-x-16 gap-y-12 py-20 sm:py-28 lg:grid-cols-12`}>
            <div className="lg:col-span-7">
              <h2 className={ms.h1}>Talk to us</h2>
              <p className="mt-6 max-w-[46ch] text-[19px] leading-[1.5] text-ms-on-field-muted">
                Tell us about your organization and how many people you want to serve. We will follow up by email.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
                <button type="button" onClick={openContact} className={ms.btnGilt}>
                  Contact
                </button>
                <p className="text-[16px] text-ms-on-field-muted">We typically reply within a few business days.</p>
              </div>
            </div>
            <img
              src={logoSrc()}
              alt=""
              width={1112}
              height={944}
              loading="lazy"
              decoding="async"
              className="hidden h-auto w-full max-w-[380px] justify-self-end lg:col-span-5 lg:block"
            />
          </section>

          <footer className="bg-ms-field-deep pb-10 pt-14">
            <div className={`${ms.container} grid gap-10 sm:grid-cols-2 lg:grid-cols-[1.6fr_1fr_1fr_1.4fr]`}>
              <div className="sm:col-span-2 lg:col-span-1">
                <div className="flex items-center gap-3">
                  <LogoMark className="h-11 w-auto max-w-[3.25rem]" />
                  <span className="mysl8te-wordmark text-[20px]">MYSL8TE</span>
                </div>
                <p className="mt-4 max-w-[30ch] text-[16px] leading-normal text-ms-on-field-muted">
                  Elevate the learning experience.
                </p>
              </div>
              <div>
                <h3 className={footerHeadingClass}>Platform</h3>
                <ul className="mt-3">
                  <li>
                    <Link to="/catalog" className={footerLinkClass}>
                      Catalog
                    </Link>
                  </li>
                  <li>
                    <Link to="/find-school" className={footerLinkClass}>
                      Sign in
                    </Link>
                  </li>
                  <li>
                    <Link to="/help" className={footerLinkClass}>
                      Help
                    </Link>
                  </li>
                  <li>
                    <button type="button" onClick={openContact} className={`${footerLinkClass} w-full text-left`}>
                      Contact
                    </button>
                  </li>
                </ul>
              </div>
              <div>
                <h3 className={footerHeadingClass}>On this page</h3>
                <ul className="mt-3">
                  <li>
                    <a href="#top" className={footerLinkClass}>
                      Home
                    </a>
                  </li>
                  <li>
                    <a href="#features" className={footerLinkClass}>
                      Features
                    </a>
                  </li>
                  <li>
                    <a href="#about" className={footerLinkClass}>
                      About
                    </a>
                  </li>
                </ul>
              </div>
              <div>
                <h3 className={footerHeadingClass}>After sign-in</h3>
                <p className="mt-4 max-w-[34ch] text-[16px] leading-normal text-ms-on-field-muted">
                  Your dashboard, courses, calendar and to-do list open once you are signed in.
                </p>
              </div>
            </div>
            <p className={`${ms.container} mt-14 text-[15px] text-ms-on-field-muted`}>
              © {new Date().getFullYear()} <span className="mysl8te-wordmark text-[0.9em]">MYSL8TE</span>. All rights
              reserved.
            </p>
          </footer>
        </div>
      </main>
      <ContactInquiryModal open={contactOpen} onOpenChange={setContactOpen} />
    </div>
  );
};

export default LandingPage;
