import type { Guide } from './types';

export const learningGuides: Guide[] = [
  {
    slug: 'join-a-course',
    title: 'Join a course with a code or QR',
    summary: 'Scan the course QR or type the join code, then wait for the teacher to approve you.',
    topic: 'classwork',
    audience: ['student'],
    keywords: 'enrol enroll class code scan camera waitlist full catalog add course',
    open: { label: 'Open your dashboard', to: '/dashboard' },
    sections: [
      {
        steps: [
          'Open your **Dashboard**.',
          'Choose **Join with QR** and point the camera at the code, or choose **Enter join code** and type the 8 characters your teacher gave you.',
          'Wait for the teacher to approve you. The course then appears on your dashboard.',
        ],
      },
      {
        heading: 'If it does not work',
        points: [
          'If the course is full, you join the waitlist. When a place opens, the first person waiting gets it. You can leave the waitlist from the **Catalog**.',
          'If the camera does not open, allow camera access in the browser, or use **Scan an Image File** with a photo of the code.',
          'If your school adds you to courses itself, you do not need a code. Ask the office if a course is missing.',
        ],
      },
    ],
    image: { name: 'student-dashboard', alt: 'A student dashboard with Join with QR and Enter join code above one course' },
    related: ['submit-an-assignment', 'course-missing'],
  },
  {
    slug: 'course-missing',
    title: 'A course is missing from your dashboard',
    summary: 'The course may not be published, or you may still be waiting for approval.',
    topic: 'classwork',
    audience: ['student'],
    keywords: 'cannot see course disappeared not showing enrolled unpublished gone class',
    sections: [
      {
        points: [
          'The teacher may not have published it yet. Students see a course only after it is published.',
          'If you joined with a code, the teacher may still need to approve you.',
          'You may be signed in with a different account. Open **Account** and check the email address.',
          'The course may have ended and been archived.',
        ],
        text: ['Ask the teacher of the course first. They can see whether you are on the list of students.'],
      },
    ],
    related: ['join-a-course', 'which-email-to-use', 'send-a-message'],
  },
  {
    slug: 'submit-an-assignment',
    title: 'Submit an assignment',
    summary: 'Write your answer or attach files, then submit and check that it went through.',
    topic: 'classwork',
    audience: ['student'],
    keywords: 'homework upload hand in turn in resubmit late deadline file photo submission',
    sections: [
      {
        steps: [
          'Open the course, choose **Assignments**, and open the assignment.',
          'Read the instructions, the due date and the accepted file types.',
          'Type your answers, or add your files under **Upload Files**. The page shows the kind of work the teacher asked for.',
          'Check everything, then choose **Submit**.',
          'Look for **Turned In!** with the date and time. That is your proof that it went through.',
        ],
      },
      {
        heading: 'If you sent the wrong file',
        text: [
          'Check the file before you submit, because you cannot replace it yourself afterwards. If it is wrong, [message your teacher](/help/articles/send-a-message) straight away and attach the right one.',
        ],
      },
      {
        heading: 'If it is late',
        text: [
          'The teacher decides whether late work is accepted. If the assignment is locked, send the teacher a message.',
        ],
      },
    ],
    image: { name: 'student-assignment', alt: 'An assignment page with the due date, points, an Upload Files box and the Submit button' },
    related: ['file-will-not-upload', 'see-your-grades', 'take-a-quiz'],
  },
  {
    slug: 'take-a-quiz',
    title: 'Take a quiz',
    summary: 'Know what happens with time limits and how to finish.',
    topic: 'classwork',
    audience: ['student'],
    keywords: 'test exam timed timer start submit attempt time limit auto submit paper',
    sections: [
      {
        steps: [
          'Open the course, choose **Quizzes**, and open the quiz.',
          'Read the instructions and the time limit before you begin.',
          'Choose **Take the Quiz**. If it is timed, choose **Start quiz** when you are ready, because the clock starts then.',
          'Answer the questions, then choose **Submit Quiz**.',
        ],
      },
      {
        heading: 'Timed quizzes',
        points: [
          'The quiz submits itself when the time is up, with the answers you have given.',
          'The clock keeps running if you close the page.',
          'Use a steady connection, and close other apps first.',
        ],
      },
      {
        heading: 'Paper quizzes',
        text: ['Some quizzes ask you to work on paper and upload photos of your pages. Check that every page is readable before you submit.'],
      },
    ],
    related: ['join-a-quizwave-game', 'see-your-grades', 'file-will-not-upload'],
  },
  {
    slug: 'see-your-grades',
    title: 'See your grades and feedback',
    summary: 'Find your scores, your teacher’s comments, and why a grade may not show.',
    topic: 'classwork',
    audience: ['student'],
    keywords: 'marks score result percentage missing zero comments feedback not showing awaiting release',
    sections: [
      {
        steps: [
          'Open the course and choose **Grades**.',
          'Find the assignment or quiz. You see the score, what it is out of, and any feedback from the teacher.',
          'Open the item to see your answers, marks on your file, and the rubric if there is one.',
        ],
      },
      {
        heading: 'What the words mean',
        points: [
          '**Missing** means the due date has passed and nothing was submitted. It can count as zero until you hand it in.',
          '**Offline** means you did the work outside the app, and the teacher enters the grade.',
          '“Your grade is awaiting instructor release” means it is marked, and the teacher has not shown it yet.',
        ],
      },
      {
        heading: 'If a grade looks wrong',
        text: ['Send the teacher a message and name the assignment. Support cannot change grades.'],
      },
    ],
    image: { name: 'student-grades', alt: 'The My Grades page listing scores and instructor feedback for each item' },
    related: ['submit-an-assignment', 'see-your-transcript', 'send-a-message'],
  },
  {
    slug: 'see-your-transcript',
    title: 'See your transcript',
    summary: 'View an unofficial copy of your grades for each reporting period.',
    topic: 'classwork',
    audience: ['student'],
    keywords: 'gpa cgpa sgpa marksheet report card official certificate download results semester term',
    open: { label: 'Open your transcript', to: '/reports/transcript' },
    sections: [
      {
        steps: ['Open **Account**, then **Report**.', 'Choose the reporting period.', 'Read your courses, credits and grades for that period.'],
      },
      {
        heading: 'If you need an official copy',
        text: [
          'This page is an unofficial copy. Official grades appear after your school or college posts and finalizes the term. Ask the office for a signed transcript or certificate.',
        ],
      },
    ],
    related: ['see-your-grades', 'change-your-profile'],
  },
  {
    slug: 'join-a-quizwave-game',
    title: 'Join a QuizWave game',
    summary: 'Enter the PIN your teacher shows, choose a nickname and play.',
    topic: 'classwork',
    audience: ['student'],
    keywords: 'live quiz pin game nickname leaderboard kahoot quizwave',
    sections: [
      {
        steps: [
          'Open the course and choose **Join QuizWave** on its overview.',
          'Enter the 6-digit PIN your teacher is showing.',
          'Enter a nickname your class will recognise, because it appears on the leaderboard. Then choose **Join Quiz**.',
          'Wait on the page. The first question appears when the teacher starts.',
        ],
      },
      {
        text: ['A PIN works only while that game is open. If it is refused, check the number with your teacher.'],
      },
    ],
    related: ['take-a-quiz', 'host-a-quizwave-game'],
  },
  {
    slug: 'my-semester',
    title: 'Choose courses, fill exam forms and see results at university',
    summary: 'My semester has your course choice, exam forms, hall tickets, results and degree progress.',
    topic: 'classwork',
    audience: ['student'],
    keywords: 'college university semester register courses credits elective exam form hall ticket sgpa cgpa result backlog degree',
    open: { label: 'Open My semester', to: '/my-college' },
    sections: [
      {
        points: [
          '**Course choice**: add your courses while add and drop is open, then choose **Send for approval**.',
          '**Exams**: choose **Fill exam form** when forms open. Your hall ticket appears here once the office approves the form.',
          '**Results**: published marks for each semester, with your SGPA and CGPA.',
          '**Degree progress**: credits you have and credits you still need.',
        ],
      },
      {
        heading: 'If you can’t see it',
        text: ['On a phone, open the menu at the top of your dashboard. Only colleges and universities have this page. If it says your programme is not set, ask the office to add it.'],
      },
    ],
    related: ['timetable-and-calendar'],
  },
  {
    slug: 'timetable-and-calendar',
    title: 'See your timetable and due dates',
    summary: 'Your timetable shows classes. Your calendar and Up next show work that is due.',
    topic: 'classwork',
    audience: ['student', 'teacher'],
    keywords: 'schedule periods class time deadline calendar to do events today',
    open: { label: 'Open your timetable', to: '/my-timetable' },
    sections: [
      {
        points: [
          '**Timetable** shows your classes for the day and week. It fills in once the office has set up the school’s timetable.',
          '**Calendar** shows due dates and events from all your courses.',
          '**Up next** on your dashboard lists what is due soon.',
        ],
      },
      {
        heading: 'If the timetable is empty or wrong',
        text: ['Tell the school office. Teachers and students cannot change it.'],
      },
    ],
    related: ['course-missing', 'set-up-timetable'],
  },
  {
    slug: 'library-books',
    title: 'See the library books you have',
    summary: 'Check due dates and search the school’s catalogue.',
    topic: 'classwork',
    audience: ['student'],
    keywords: 'library borrow return fine due book catalogue',
    open: { label: 'Open your library page', to: '/my-library' },
    sections: [
      {
        steps: [
          'Open **Account**, then **Library**.',
          '**Books on loan** lists each book and its due date.',
          'Use **Find a book** to search by title, author or number.',
        ],
      },
      { text: ['Borrow and return books at the library desk. The page is there only if your school uses the library section.'] },
    ],
    related: ['timetable-and-calendar'],
  },
];
