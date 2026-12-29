import type { Guide } from './types';

export const officeGuides: Guide[] = [
  {
    slug: 'find-your-way-in-the-office',
    title: 'Find a student or a job in the Office',
    summary: 'Type a name, or what you want to do, in the box at the top of every Office page.',
    topic: 'office',
    audience: ['office', 'admin'],
    keywords: 'search menu home where is find page navigate shortcut job',
    open: { label: 'Open Office', to: '/registrar/dashboard' },
    sections: [
      {
        heading: 'Search',
        steps: [
          'Open **Office** and choose the box at the top. On a computer you can also press **/**.',
          'Type a student’s name, admission number or class, such as **6-A**. You can also type a job, such as **transfer certificate**.',
          'Type both to go straight there. **Meera fees** opens what Meera owes.',
          'Choose a result.',
        ],
      },
      {
        heading: 'Home and the menu',
        points: [
          '**Home** has the most common jobs, then a list of what is waiting for you.',
          'The menu has what you use every day first, then what you use through the year, then reports and set up.',
          'Some parts have more than one page. Their links are along the top. For example, **Students** has certificates and welfare.',
          'Student numbers, attendance and fee totals are in **Reports**, then **School overview**.',
        ],
      },
    ],
    related: ['student-page', 'add-a-student-record'],
  },
  {
    slug: 'import-students',
    title: 'Import students from a spreadsheet',
    summary: 'Upload one file with every student and up to two guardians each.',
    topic: 'office',
    audience: ['office', 'admin'],
    keywords: 'bulk upload csv excel xlsx fedena entab migrate move old system admission number template',
    needsComputer: true,
    open: { label: 'Open student records', to: '/registrar/records' },
    sections: [
      {
        steps: [
          'Open **Office**, then **Students**.',
          'Choose **Import**, then **Download template**.',
          'Fill in one student per row. Write dates as DD/MM/YYYY.',
          'Choose where the file comes from: our template, Fedena or Entab.',
          'Choose the file, then choose **Check file**. Nothing is saved yet.',
          'Read the list of problems, fix them in your spreadsheet, and check again.',
          'Choose **Import**.',
        ],
      },
      {
        heading: 'Good to know',
        points: [
          'A row with an admission number you already have updates that student. Blank cells leave the old value alone.',
          'Two students with the same guardian phone number share that guardian, so brothers and sisters stay linked.',
          'Add your classes under **Classes and timetable** first, so students can be placed in them.',
        ],
      },
    ],
    image: { name: 'office-import', alt: 'The import panel in Student records with Download template, Choose file, Check file and Import' },
    related: ['add-a-student-record', 'give-students-logins', 'set-up-timetable'],
  },
  {
    slug: 'add-a-student-record',
    title: 'Add or update one student',
    summary: 'Create the record, then add guardians, documents and consent.',
    topic: 'office',
    audience: ['office', 'admin'],
    keywords: 'new admission student profile guardian parent details edit aadhaar apaar withdraw transfer',
    needsComputer: true,
    open: { label: 'Open student records', to: '/registrar/records' },
    sections: [
      {
        steps: [
          'Open **Student records** and choose **Add student**.',
          'Enter the name, class and date of birth. Leave the admission number blank to use the next one.',
          'Choose **Save and open**.',
          'Open the **Details** tab, fill in what you have and choose **Save student record**.',
          'Open the **Family** tab and choose **Add guardian** for each parent or guardian.',
        ],
      },
      {
        heading: 'Find a student later',
        text: ['Everyone is listed when the page opens. Search by name, admission number, class such as 6-A, or APAAR ID. Choose **Show all students** to clear the search.'],
      },
      {
        heading: 'Record or sign-in account?',
        text: [
          'The record holds admission details and guardians. The sign-in account lets the student use MySl8te. A student can have a record without an account, and you can [add a login](/help/articles/give-students-logins) at any time.',
        ],
      },
      {
        heading: 'If students can sign in but have no record',
        steps: [
          'Open **Student records**. These students are at the top, under **No Office record yet**.',
          'Tick the students who are in the same class. You can search for more, and the ticks stay.',
          'Choose the class, or the programme and semester, then choose **Create records**.',
        ],
        text: ['Each record is linked to the login they already have. Their courses and grades stay as they are, and they join the courses of the class you chose.'],
      },
    ],
    related: ['import-students', 'give-students-logins', 'give-parents-access'],
  },
  {
    slug: 'student-page',
    title: 'See everything about one student',
    summary: 'Fees, attendance, results, family and papers are all on the student’s page.',
    topic: 'office',
    audience: ['office', 'admin'],
    keywords: 'student record profile fees due attendance percent marks result certificate change class section missing overview',
    needsComputer: true,
    open: { label: 'Open student records', to: '/registrar/records' },
    sections: [
      {
        steps: [
          'Open **Student records**, search for the student and open their record.',
          'Read **Overview**: fees due, attendance, results, who to call and what is still missing.',
          'Open a tab for more: **Fees**, **Attendance**, **Results**, **Details**, **Family**, **Papers** or **History**.',
        ],
      },
      {
        heading: 'Do something for the student',
        points: [
          '**Issue certificate** opens the certificate form with the student chosen.',
          '**Change class** moves them to another class or section, with a new roll number.',
          '**Leaving school** checks dues, issues the certificates and closes the record.',
        ],
      },
      {
        heading: 'Good to know',
        points: [
          'Office staff can see fees. The accountant or a school admin takes payments.',
          'Course marks show once the student has a login.',
          'A dot beside **Details** means you have changes there that are not saved.',
        ],
      },
    ],
    related: ['add-a-student-record', 'give-students-logins', 'student-leaving'],
  },
  {
    slug: 'give-students-logins',
    title: 'Give a student a login',
    summary: 'Create the account from the student’s record and send a link to set the password.',
    topic: 'office',
    audience: ['office', 'admin'],
    keywords: 'account username password student cannot sign in invite link send again',
    needsComputer: true,
    open: { label: 'Open student records', to: '/registrar/records' },
    sections: [
      {
        steps: [
          'Open the student’s record, then the **Details** tab, and find **Student login**.',
          'Choose **Give student login**.',
          'Enter the address they will sign in with. It can be a new school address.',
          'Enter an address they can open now. The link to set a password goes there.',
          'Choose **Create login**.',
        ],
      },
      {
        heading: 'If the student already has an account',
        text: ['Choose **Link existing login** so their marks and attendance reach the record.'],
      },
      {
        heading: 'If the student lost the link or password',
        text: ['Open the **Details** tab again and choose **Send password link**.'],
      },
      {
        heading: 'See who still needs a login',
        text: ['In **Student records**, set the **Login** filter to **No login yet**.'],
      },
    ],
    related: ['give-parents-access', 'add-a-student-record', 'activate-your-account'],
  },
  {
    slug: 'give-parents-access',
    title: 'Give parents access to the app',
    summary: 'Send each guardian a link from the student’s record.',
    topic: 'office',
    audience: ['office', 'admin'],
    keywords: 'parent login guardian invite link whatsapp resend remove access custody',
    needsComputer: true,
    open: { label: 'Open student records', to: '/registrar/records' },
    sections: [
      {
        steps: [
          'Open the student’s record, then the **Family** tab.',
          'Check that the guardian has an email address.',
          'Choose **Give parent app access**. The link goes to that address.',
          'You can also choose **Copy link** and send it yourself.',
        ],
      },
      {
        heading: 'Good to know',
        points: [
          'The link works for 7 days. Choose **Resend app link** for a new one.',
          'One login shows every child that guardian is linked to.',
          'Choose **Remove app access** when someone should no longer see the child.',
          'Use the custody note for pick-up or court restrictions. It does not block the app by itself.',
        ],
      },
    ],
    related: ['parent-first-login', 'add-a-student-record', 'send-a-circular'],
  },
  {
    slug: 'set-up-timetable',
    title: 'Set up classes and the timetable',
    summary: 'Add classes and subjects, set the school day, then place each subject.',
    topic: 'office',
    audience: ['office', 'admin'],
    keywords: 'sections bell schedule period break cover substitute class teacher subject room',
    needsComputer: true,
    open: { label: 'Open the timetable', to: '/registrar/timetable' },
    sections: [
      {
        steps: [
          'Open **Office**, then **Classes and timetable**, and choose the academic year.',
          'In **Classes and subjects**, enter your classes and sections, and choose **Add classes**.',
          'Choose **Set up** beside a class. Set the class teacher, then add each subject with its teacher and its course.',
          'In **Bell schedule**, set the start and end of each period and the breaks. Choose **Save bell schedule**.',
          'In **Timetable**, choose a class and pick a subject for each period. Choose **Save timetable**.',
        ],
      },
      {
        heading: 'Students join their class’s courses by themselves',
        text: [
          'When a subject has a course, every student in the class is enrolled in it. New students join as soon as they have a login, and a student who changes section changes courses too.',
          'At year end, last year’s courses are marked completed and work and grades are kept. Link next year’s classes to new courses, so last year’s students are not mixed in.',
          'A student you take off a course yourself stays off it.',
        ],
      },
      {
        heading: 'When a teacher is away',
        text: ['Open **Cover**, choose the date and tick who is away. Then choose a free teacher for each period.'],
      },
      { text: ['Teachers, students and parents see the saved timetable straight away.'] },
    ],
    related: ['add-terms', 'attendance-office', 'timetable-and-calendar'],
  },
  {
    slug: 'add-terms',
    title: 'Add terms or semesters',
    summary: 'Create each term with its dates, so courses and grades have somewhere to go.',
    topic: 'office',
    audience: ['office', 'admin'],
    keywords: 'academic year semester trimester dates session start end enrolment',
    needsComputer: true,
    open: { label: 'Open terms', to: '/registrar/terms' },
    sections: [
      {
        steps: [
          'Open **Office**, then **Classes and timetable**, then **Terms**.',
          'Choose the season and the academic year. The name and code fill in for you, and you can change them.',
          'Enter the start and end dates.',
          'Add enrolment and grading dates if they differ from the term dates.',
          'Choose **Create term**.',
        ],
      },
      { text: ['Teachers can then choose the term when they create a course.'] },
    ],
    related: ['create-a-course', 'finalize-grades', 'set-up-timetable'],
  },
  {
    slug: 'attendance-office',
    title: 'Check attendance across the school',
    summary: 'See which registers are taken, who is absent, and who is below the limit.',
    topic: 'office',
    audience: ['office', 'admin'],
    keywords: 'absent register month percentage 75% shortage leave export',
    needsComputer: true,
    open: { label: 'Open attendance', to: '/registrar/attendance' },
    sections: [
      {
        points: [
          '**Today** shows how many registers are taken and lists absent students.',
          '**Below 75%** lists students under the limit. You can change the percentage.',
          '**Month register** shows a class for the month, and can be exported.',
          '**Leave** is where you approve requests or record leave yourself.',
        ],
      },
      {
        heading: 'If a teacher has not taken the register',
        text: ['You can take it for them. Choose **Take a register** and pick the class.'],
      },
    ],
    related: ['class-register', 'set-up-timetable'],
  },
  {
    slug: 'run-admissions',
    title: 'Run an admissions intake',
    summary: 'Open an intake, share the application form, and move each applicant to enrolment.',
    topic: 'office',
    audience: ['office', 'admin'],
    keywords: 'enquiry application form offer seat waitlist quota rte test new student intake',
    needsComputer: true,
    open: { label: 'Open admissions', to: '/registrar/admissions' },
    sections: [
      {
        heading: 'Open an intake',
        steps: [
          'Open **Office**, then **Admissions**, and choose **New intake**.',
          'Name it, for example with the year, and set the seats for each class.',
          'Turn on **Online application form** if families should apply from a link.',
          'Choose **Save intake**, then copy the link to your website or messages.',
        ],
      },
      {
        heading: 'Work through applications',
        steps: [
          'Open an application. Check the documents, and add notes or a follow-up date.',
          'Under **Next step**, choose what happened, such as **Start review** or **Offer a seat**.',
          'When the family is ready, choose **Admit now**. After an offer, the admit form is already open.',
          'Check the class, fee bill, papers and parent email, then press **Admit**. All of it is set up together.',
        ],
      },
      { text: ['For a phone or walk-in enquiry, choose **New enquiry** and fill in the details yourself.'] },
    ],
    related: ['add-a-student-record', 'set-up-fees', 'give-parents-access'],
  },
  {
    slug: 'send-a-circular',
    title: 'Send a notice to the school',
    summary: 'Write to everyone, some classes or staff, and see who has read it.',
    topic: 'office',
    audience: ['office', 'admin'],
    keywords: 'circular announcement parents message whole school template read receipt sms',
    needsComputer: true,
    open: { label: 'Open notices', to: '/registrar/circulars' },
    sections: [
      {
        steps: [
          'Open **Office**, then **Notices**, and choose **Write**.',
          'Enter a title and message, or start from a template.',
          'Choose who gets it: the whole school, or some classes.',
          'Choose **Save draft** to finish later, or **Send now**.',
        ],
      },
      {
        heading: 'See who read it',
        text: ['Open the notice in the list. You can show people who have not read it, and people without an app login.'],
      },
      { text: ['A notice cannot be changed after it is sent. If something is wrong, send a correction.'] },
    ],
    image: { name: 'circulars', alt: 'The Write tab in Notices with a title, message and choice of who gets it' },
    related: ['give-parents-access', 'post-an-announcement'],
  },
  {
    slug: 'set-up-fees',
    title: 'Set up fees and bill students',
    summary: 'Add fee heads, build a fee structure, then create the bills.',
    topic: 'office',
    audience: ['office', 'admin'],
    keywords: 'fee structure instalment tuition late fine gst sibling discount concession bill charge',
    needsComputer: true,
    open: { label: 'Open fees', to: '/registrar/fees' },
    sections: [
      {
        steps: [
          'Open **Office**, then **Fees**, and choose **Set up**.',
          'Under **Fee heads**, add each kind of fee, such as tuition or transport.',
          'Choose **New structure**. Enter the year, the classes, the instalments with due dates, and any late fee.',
          'Choose **Save structure**.',
          'Check it, then choose **Bill students**. Each student in those classes gets a bill.',
        ],
      },
      {
        heading: 'Receipts',
        text: ['In the same place, enter the name, address and number style to print on receipts, then choose **Save settings**.'],
      },
      {
        heading: 'Moving from another system',
        text: [
          'Under **Dues from your old system**, download the template, fill in what each student still owes, and choose **Check file**. Then choose **Add the bills**. Uploading the same file twice does not double anything.',
        ],
      },
    ],
    image: { name: 'fees-setup', alt: 'The Set up tab in Fees with fee heads, structures and receipt details' },
    related: ['collect-a-fee', 'see-fees'],
  },
  {
    slug: 'collect-a-fee',
    title: 'Take a payment and print a receipt',
    summary: 'Find the student, record what they paid, and print the receipt.',
    topic: 'office',
    audience: ['office', 'admin'],
    keywords: 'cash cheque upi bounced refund concession waive cancel receipt dues reminder overdue accountant',
    needsComputer: true,
    open: { label: 'Open fees', to: '/registrar/fees' },
    sections: [
      {
        steps: [
          'Open **Fees** and choose **Collect**.',
          'Search by name, admission number or class, and choose the student.',
          'Under **Take a payment**, enter the amount, how it was paid and the date.',
          'Choose **Record**, then **Print receipt**.',
        ],
      },
      {
        heading: 'Common changes',
        points: [
          'Cheque returned: choose **Bounced** beside the receipt. The amount becomes due again.',
          'Discount: use **Add concession**, and write the reason.',
          'One-off cost, such as a lost ID card: use **Add charge**.',
        ],
      },
      {
        heading: 'Remind parents',
        text: ['Open **Dues**, choose a class or tick students, and choose the remind button. Anyone reminded in the last day is skipped.'],
      },
    ],
    related: ['set-up-fees', 'see-fees'],
  },
  {
    slug: 'set-up-an-exam',
    title: 'Run an exam and publish results',
    summary: 'Set up the exam, open it for marks, follow the marks as they come in, then lock and publish.',
    topic: 'office',
    audience: ['office', 'admin'],
    keywords: 'exam marks date sheet half yearly annual unit test report card results lock publish pass mark',
    needsComputer: true,
    open: { label: 'Open exams and marks', to: '/registrar/exams' },
    sections: [
      {
        steps: [
          'Open **Office**, then **Results**, then **Exams and marks**.',
          'Choose **New exam**. Name it, tick the classes, and set the marks columns. Add the date sheet if you have it.',
          'Choose **Open marks entry**. Subject teachers now see their mark sheets under **Marks**.',
          'Choose **Marks** beside the exam to see which subjects are still missing marks. You can open a sheet and fill it in yourself.',
          'When every mark is in, choose **Lock marks**. Teachers can’t change them after that.',
          'Choose **Publish results**. Parents can now see the report card.',
        ],
      },
      { text: ['For one student’s report card, open **Results and report cards** and choose the class.'] },
    ],
    related: ['enter-exam-marks', 'year-end'],
  },
  {
    slug: 'year-end',
    title: 'Move students up at the end of the year',
    summary: 'Set up next year’s classes, move each class up, and pass out the final class.',
    topic: 'office',
    audience: ['office', 'admin'],
    keywords: 'promotion promote detain repeat stay back graduate passed out alumni new year class change',
    needsComputer: true,
    open: { label: 'Open year end', to: '/registrar/year-end' },
    sections: [
      {
        steps: [
          'After the last school day, open **Office**, then **Year end**.',
          'Choose **Set up classes** to copy this year’s classes to the new year.',
          'Open a class. Each student shows their result: passed, to sit again, did not pass, or marks missing.',
          'Passed students are set to move up. From class 9, a student who did not pass is set to stay back. Change any of them.',
          'For a student you can’t settle yet, choose **Decide later**. Bills for the new year wait until everyone is decided.',
          'If anyone moves on without a clear pass, tick the box to say you have checked. Then choose **Confirm class**. The next class opens by itself.',
          'When every class is done, the accountant or school admin makes the new year’s bills.',
        ],
      },
      {
        heading: 'Where results come from',
        text: [
          'Results come from this year’s marks in **Exams and marks**. A class with no exam marks uses the signed-off grades of the courses linked to its subjects. With neither, you decide without results.',
          'The pass mark, how many subjects a student can sit again, and the class from which a student can stay back are in **Exams and marks**, under **Report card settings**.',
        ],
      },
      { text: ['Made a mistake? Open the class again and choose **Undo** beside the student.'] },
    ],
    related: ['set-up-an-exam', 'student-leaving', 'set-up-fees'],
  },
  {
    slug: 'semester-end',
    title: 'Move university students to the next semester',
    summary: 'Set each student’s programme and semester, then move them up from their results.',
    topic: 'office',
    audience: ['office', 'admin'],
    keywords: 'college university semester programme program promote atkt backlog carry credits degree complete graduate batch enrolment number',
    needsComputer: true,
    open: { label: 'Open semester end', to: '/registrar/semester-end' },
    sections: [
      {
        heading: 'Set a programme and semester',
        points: [
          'One student: open their record and use **Programme and semester**.',
          'Many students: open **Semester end**. Anyone with no programme or semester is listed first. Tick them and choose where they are now.',
          'New admissions who applied to a programme start in semester 1 by themselves.',
        ],
      },
      {
        heading: 'When a term ends',
        steps: [
          'Publish the results under **College academics**, then **University exams**.',
          'Open **Office**, then **Semester end**, and check the term at the top.',
          'Open a programme and semester. Each student’s results suggest whether they move up, stay or complete the programme.',
          'Change anyone you need to. Going past a rule needs a reason.',
          'Choose **Confirm**. Students can then choose courses for the new semester.',
        ],
      },
      {
        text: [
          'To limit how many failed courses a student can carry, open **College academics**, then **Programme rules**, and fill in **Failed courses allowed when moving up**.',
          'Made a mistake? Open the semester again and choose **Undo** beside the student.',
        ],
      },
    ],
    related: ['student-leaving', 'add-a-student-record'],
  },
  {
    slug: 'student-leaving',
    title: 'Close a student’s record when they leave',
    summary: 'Check dues and books, issue the transfer certificate and close the record together.',
    topic: 'office',
    audience: ['office', 'admin'],
    keywords: 'leaving left withdraw transfer certificate tc passed out alumni dues close',
    needsComputer: true,
    open: { label: 'Open student records', to: '/registrar/records' },
    sections: [
      {
        steps: [
          'Open the student’s record and choose **Leaving school**.',
          'Choose **Passed out** or **Moving to another school**.',
          'If fees are due, choose **Tell the accountant**. A school admin can allow leaving with dues and give a reason.',
          'Fill in the reason and date, and choose **Preview** to check the certificate.',
          'Choose **Issue and close record**, then print. The student can no longer sign in and comes off their courses. Transcripts still show those courses.',
          'If it was a mistake, a school admin can cancel the certificate. That gives the login and courses back.',
        ],
      },
      {
        heading: 'Students who left earlier',
        steps: [
          'In **Student records**, set **Login** to **Left, can still sign in**. Office Home also tells you when there are any.',
          'Check the list. Choose **End access** next to a student, or **End access for all** shown, then confirm.',
        ],
      },
    ],
    related: ['issue-a-certificate', 'year-end'],
  },
  {
    slug: 'issue-a-certificate',
    title: 'Issue a certificate',
    summary: 'Print a bonafide, transfer, character or migration certificate that anyone can check.',
    topic: 'office',
    audience: ['office', 'admin'],
    keywords: 'tc transfer certificate leaving bonafide character migration verify qr duplicate',
    needsComputer: true,
    open: { label: 'Open certificates', to: '/registrar/certificates' },
    sections: [
      {
        steps: [
          'Open **Office**, then **Students**, then **Certificates**.',
          'Find the student and choose the certificate.',
          'Fill in the details, then choose the **Issue** button.',
          'Print it. The QR code on it opens a page that shows whether it is real.',
        ],
      },
      {
        heading: 'Before you issue a transfer certificate',
        text: ['It takes the student off the roll. If fees are still due, you must give a reason to continue.'],
      },
      { text: ['Every certificate stays in the register on the same page. If one was issued by mistake, open it and cancel it with a reason.'] },
    ],
    related: ['add-a-student-record', 'collect-a-fee'],
  },
  {
    slug: 'finalize-grades',
    title: 'Sign off grades for a term',
    summary: 'Check that every course has posted grades, then finalize the term.',
    topic: 'office',
    audience: ['office', 'admin'],
    keywords: 'finalise lock marks transcript term end posted amendment results gpa',
    needsComputer: true,
    open: { label: 'Open grade sign-off', to: '/registrar/grades' },
    sections: [
      {
        steps: [
          'Open **Office**, then **Results**, then **Grade sign-off**, and choose the term.',
          'Read **Status matrix**. It lists each course and whether its grades are posted.',
          'Ask teachers who have not posted to finish. See [post final grades](/help/articles/post-grades).',
          'Open **Term finalize** and choose **Preview**. It lists anything that still blocks the term.',
          'Choose **Finalize term**.',
        ],
      },
      {
        text: ['After this, grades are official and appear on transcripts. Later changes are kept in **Amendments**, so preview carefully first.'],
      },
    ],
    related: ['post-grades', 'add-terms', 'see-your-transcript'],
  },
  {
    slug: 'course-catalog',
    title: 'Choose what students see in the course catalog',
    summary: 'Show or hide courses, set how students join, and keep one subject list.',
    topic: 'office',
    audience: ['office', 'admin'],
    keywords: 'catalog list hide show course join approve self enroll subject class level elective club',
    needsComputer: true,
    open: { label: 'Open the course catalog', to: '/registrar/catalog' },
    sections: [
      {
        heading: 'Show or hide a course',
        steps: [
          'Open **Office**, then **Classes and timetable**, then **Course catalog**.',
          'Each course says whether students can see it, and why not if it is hidden.',
          'Choose **Show in catalog** or **Hide**. The teacher still has to publish the course and give it dates.',
          'Choose **Edit** to set its subject, the classes it is for, or a different way to join.',
        ],
      },
      {
        heading: 'Set the rules',
        steps: [
          'Open **Rules and subjects**.',
          'Choose whether students enroll themselves, ask the teacher, or are added only by the office. Schools start with asking the teacher; colleges start with enrolling themselves.',
          'Turn on **Students see only courses for their own class** if courses are made for certain classes.',
          'Add your subjects. Teachers then choose from the list, so each subject has one spelling.',
        ],
      },
    ],
    related: ['bulk-enrol', 'add-students'],
  },
  {
    slug: 'bulk-enrol',
    title: 'Enrol many students in a course',
    summary: 'Pick a course and students, or paste a list, and check the rules first.',
    topic: 'office',
    audience: ['office', 'admin'],
    keywords: 'bulk enroll csv paste roster course section waitlist hold transfer',
    needsComputer: true,
    open: { label: 'Open enrolment tools', to: '/registrar/operations' },
    sections: [
      {
        steps: [
          'Open **Office**, then **Set up**, then **Enrolment tools**, and choose **Bulk / CSV**.',
          'Choose the course and the students. You can also paste one line for each: student email, then course code.',
          'Choose **Preview rules**. It shows anyone who cannot be added, and why.',
          'Choose **Apply bulk enroll**.',
        ],
      },
      { text: ['Students need a login before you can enrol them.'] },
    ],
    related: ['add-students', 'give-students-logins'],
  },
];
