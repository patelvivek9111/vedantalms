import type { Guide } from './types';

export const teachingGuides: Guide[] = [
  {
    slug: 'create-a-course',
    title: 'Create and publish a course',
    summary: 'Enter the basic details, build it in private, then publish it to your students.',
    topic: 'teaching',
    audience: ['teacher', 'admin'],
    keywords: 'new class subject set up publish unpublish draft edit course code term',
    needsComputer: true,
    open: { label: 'Create a course', to: '/courses/create' },
    sections: [
      {
        steps: [
          'Open your **Dashboard** and choose **Create course**.',
          'Enter a title and description. Leave the course code empty to have one made for you.',
          'Choose how the course is scheduled: a single term, a full year with grading periods, or custom.',
          'Set the start and end dates, and the academic term if your office has added terms.',
          'Choose **Create course**.',
        ],
      },
      {
        heading: 'Show it to students',
        text: [
          'A new course is hidden from students, so you have time to prepare. When it is ready, open its **Overview** and choose **Publish**. You can choose **Unpublish** later to hide it again.',
        ],
      },
      {
        heading: 'Reuse a course',
        text: ['In **My courses**, choose the copy button beside a course to start a new one from its content.'],
      },
    ],
    image: { name: 'course-overview', alt: 'A course overview for a teacher, with quick actions, student and module counts, and the join code' },
    related: ['add-students', 'build-modules', 'create-an-assignment'],
  },
  {
    slug: 'add-students',
    title: 'Add students to a course',
    summary: 'Add them by name, or share a join code and approve each request.',
    topic: 'teaching',
    audience: ['teacher', 'admin'],
    keywords: 'enrol enroll roster people qr join code approve waitlist remove student',
    sections: [
      {
        heading: 'Add students yourself',
        steps: [
          'Open the course and choose **People**.',
          'Under **Add students**, search by name or email.',
          'Add each student. They must already have a login at your school.',
        ],
      },
      {
        heading: 'Let students join',
        steps: [
          'Open the course **Overview** and find **Course join QR**.',
          'Show the QR, print it, or copy the 8-character code.',
          'Students scan it or type the code from their dashboard.',
          'Open **People** and approve or deny each request.',
        ],
      },
      {
        heading: 'List the course in the catalog',
        text: [
          'In the course settings, turn on **List in the course catalog**. Once the course is published and has dates, students can find it there without a code. **Maximum Students** and **Prerequisites** still apply.',
          'The school office decides whether students enroll straight away, ask you first, or are added by the office. If the course is for certain classes, choose them under **Classes this course is for**.',
        ],
      },
      {
        heading: 'If a student is not found',
        text: ['They may not have a login yet. The school office can add one from the student’s record.'],
      },
    ],
    image: { name: 'course-people', alt: 'The People page of a course with the search box for adding students and the list of enrolled students' },
    related: ['give-students-logins', 'join-a-course', 'bulk-enrol'],
  },
  {
    slug: 'build-modules',
    title: 'Organise a course with modules and pages',
    summary: 'Group lessons, assignments and quizzes by week or topic.',
    topic: 'teaching',
    audience: ['teacher'],
    keywords: 'module page lesson content week unit chapter publish lock order material video',
    needsComputer: true,
    sections: [
      {
        steps: [
          'Open the course, choose **Modules**, then **Add Module**.',
          'Name it after the week or topic, then choose **Create module**.',
          'Open the module and choose the plus sign beside it to add pages, assignments and discussions.',
          'Choose the padlock beside the module when students should see it. Assignments and quizzes have their own padlock, so you can hide just one.',
        ],
      },
      {
        text: ['Students work through modules from top to bottom, so put the first lesson first.'],
      },
    ],
    image: { name: 'modules', alt: 'The Modules page of a course with one module open and its pages, quiz and assignment listed' },
    related: ['create-an-assignment', 'create-a-quiz', 'create-a-course'],
  },
  {
    slug: 'create-an-assignment',
    title: 'Create an assignment',
    summary: 'Set the instructions, dates and points, then publish it.',
    topic: 'teaching',
    audience: ['teacher'],
    keywords: 'homework task due date points rubric group offline peer review late lock file upload',
    needsComputer: true,
    sections: [
      {
        steps: [
          'Open the course, choose **Assignments**, then **Create Assignment**. You need at least one module first.',
          'In **Basic details**, enter a title, choose a module, and set when it opens and when it is due.',
          'In **Description**, write the instructions.',
          'In **Questions & files**, choose how students answer, set the points, and attach any files.',
          'Publish the assignment.',
        ],
      },
      {
        heading: 'Options worth knowing',
        points: [
          '**Lock after due date** stops late work. Leave it off to accept late submissions.',
          '**Offline assignment** is for work done on paper. You enter the grades yourself.',
          '**Group assignment** needs a group set. [Create groups](/help/articles/make-groups) first.',
          '**Require peer reviews** asks students to review each other after they submit. Your own grading stays separate.',
        ],
      },
      { text: ['Your progress is saved as you type, so you can leave and come back.'] },
    ],
    image: { name: 'create-assignment', alt: 'The first step of the Create assignment form, with title, module, options and schedule' },
    related: ['grade-submissions', 'create-a-quiz', 'make-groups'],
  },
  {
    slug: 'create-a-quiz',
    title: 'Create a quiz',
    summary: 'Build an online quiz that marks itself, or a paper quiz students upload.',
    topic: 'teaching',
    audience: ['teacher'],
    keywords: 'test exam multiple choice matching timer time limit auto grade questions feedback answers',
    needsComputer: true,
    sections: [
      {
        steps: [
          'Open the course, choose **Quizzes**, then **Create Quiz**.',
          'Enter a title, choose a module and set the dates.',
          'Choose **Online quiz** or **Paper upload quiz**.',
          'For an online quiz, set a time limit if you want one, and choose what students see after they submit.',
          'Add your questions and mark the correct answers.',
          'Publish the quiz.',
        ],
      },
      {
        heading: 'What marks itself',
        text: [
          'Multiple-choice and matching questions are marked for you. You mark written answers and paper quizzes yourself, and you can change an automatic mark.',
        ],
      },
    ],
    related: ['grade-submissions', 'host-a-quizwave-game', 'take-a-quiz'],
  },
  {
    slug: 'grade-submissions',
    title: 'Grade work and give feedback',
    summary: 'Open each submission, enter a grade, add comments and move to the next.',
    topic: 'teaching',
    audience: ['teacher'],
    keywords: 'mark marking score speedgrader annotate pdf comments release rubric auto graded bulk',
    sections: [
      {
        steps: [
          'Open the assignment and choose **Grade Submissions**.',
          'Choose a student from the list.',
          'Read the answer or open the files. You can mark directly on a document.',
          'Enter the grade and write feedback.',
          'Choose **Grade Submission**, then go to the next one.',
        ],
      },
      {
        heading: 'Work that marked itself',
        text: ['Check the result, then choose **Approve Auto-Grade**, or **Grade with Edits** to change it.'],
      },
      {
        heading: 'Give the same feedback to several students',
        text: ['Select their submissions, then choose **Apply Feedback**.'],
      },
    ],
    image: { name: 'grading', alt: 'The grading page with a student’s submission, a grade box and a feedback box' },
    related: ['post-grades', 'create-an-assignment', 'see-your-grades'],
  },
  {
    slug: 'post-grades',
    title: 'Use the gradebook and post final grades',
    summary: 'Check every score in one table, then post grades so the office can finalize the term.',
    topic: 'teaching',
    audience: ['teacher'],
    keywords: 'gradebook final marks missing zero term finalize overall export lifecycle',
    needsComputer: true,
    sections: [
      {
        steps: [
          'Open the course and choose **Gradebook**.',
          'Use **Needs grading** to find work you have not marked.',
          'Check the overall column. The line above the table says how missing work is counted.',
          'When the term is complete, open **Grade lifecycle & provenance** and choose **Post grades**.',
        ],
      },
      {
        heading: 'After you post',
        text: [
          'Posting tells the office that your grades are ready. The office then finalizes the term for the whole school or college. Ask the office if a grade must change after that.',
        ],
      },
    ],
    image: { name: 'gradebook', alt: 'The gradebook with students in rows and assignments in columns' },
    related: ['grade-submissions', 'finalize-grades'],
  },
  {
    slug: 'post-an-announcement',
    title: 'Post an announcement',
    summary: 'Tell everyone in the course at once, now or at a time you choose.',
    topic: 'teaching',
    audience: ['teacher'],
    keywords: 'notice news message class schedule delay comments attach',
    sections: [
      {
        steps: [
          'Open the course, choose **Announcements**, then **Create announcement**.',
          'Write a title and your message, and attach files if you need to.',
          'Under **Post to**, keep everyone or choose a group.',
          'Open **Advanced options** to delay posting or to allow comments.',
          'Choose **Save**.',
        ],
      },
      { text: ['For a private message to one student, [use your inbox](/help/articles/send-a-message) instead.'] },
    ],
    related: ['send-a-message', 'run-a-discussion'],
  },
  {
    slug: 'run-a-discussion',
    title: 'Start a discussion or a poll',
    summary: 'Ask the class a question and let students reply or vote.',
    topic: 'teaching',
    audience: ['teacher'],
    keywords: 'forum thread reply vote survey question opinion pinned',
    sections: [
      {
        heading: 'Discussion',
        steps: [
          'Open the course and choose **Discussions**.',
          'Choose **Create New Thread**, then write a title and a question.',
          'Publish it. Students reply under it, and you can pin important threads to the top.',
        ],
      },
      {
        heading: 'Poll',
        steps: [
          'Open the course, choose **Polls**, then **Create Poll**.',
          'Write the question, add the options and set an end date.',
          'Choose whether students can pick more than one option and whether they see the results.',
        ],
      },
    ],
    related: ['post-an-announcement', 'make-groups'],
  },
  {
    slug: 'make-groups',
    title: 'Put students into groups',
    summary: 'Create a group set for projects and group assignments.',
    topic: 'teaching',
    audience: ['teacher'],
    keywords: 'team project split random self signup group set',
    sections: [
      {
        steps: [
          'Open the course, choose **Groups**, then **Create Group Set**.',
          'Name the set, for example after the project.',
          'Choose how to form groups: later by hand, by number of groups, or by number of students in each.',
          'Turn on **Allow self-signup** if students should choose their own group.',
          'Choose **Create**.',
        ],
      },
      { text: ['Each group gets its own space. To grade a group together, choose this set when you create a group assignment.'] },
    ],
    related: ['create-an-assignment', 'run-a-discussion'],
  },
  {
    slug: 'enter-exam-marks',
    title: 'Enter exam marks',
    summary: 'Fill in the mark sheet for each subject you teach.',
    topic: 'teaching',
    audience: ['teacher'],
    keywords: 'exam marks sheet half yearly annual unit test absent report card class teacher remarks',
    needsComputer: true,
    open: { label: 'Open your mark sheets', to: '/exam-marks' },
    sections: [
      {
        steps: [
          'Choose **Marks** in the menu. You see one sheet for each subject and exam that is open.',
          'Choose **Enter marks**.',
          'Fill in each student’s marks, or tick **Absent**. A student left blank counts as not entered, not as zero.',
          'Choose **Save marks**. You can come back and change them until the office locks the exam.',
        ],
      },
      { text: ['Class teachers also fill in the term record and see results for their class on the same page.'] },
    ],
    related: ['class-register'],
  },
  {
    slug: 'class-register',
    title: 'Take attendance',
    summary: 'Use the class register for the school day, or course attendance for one course.',
    topic: 'teaching',
    audience: ['teacher'],
    keywords: 'attendance register present absent late roll call class teacher leave excused',
    open: { label: 'Open the class register', to: '/class-register' },
    sections: [
      {
        heading: 'Class register, for class teachers',
        steps: [
          'Open the [class register](/class-register). It opens on your class and today’s date.',
          'Mark each student who is absent or late.',
          'Choose **Mark the rest present**.',
          'Choose **Save register**. Parents with an app login hear about an absence straight away.',
        ],
      },
      {
        heading: 'Leave requests',
        text: ['Requests from parents show on the same page. Choose **Approve** or **Reject**. Approved leave appears in the register.'],
      },
      {
        heading: 'Attendance in one course',
        text: ['Open the course and choose **Attendance**. This is separate from the class register and suits colleges and subject teachers.'],
      },
      {
        heading: 'If it says you are not a class teacher',
        text: ['The office sets class teachers under **Timetable**. Ask them to add you.'],
      },
    ],
    related: ['answer-parents', 'attendance-office'],
  },
  {
    slug: 'host-a-quizwave-game',
    title: 'Run a live QuizWave game',
    summary: 'Build a quick quiz, show the PIN, and play it with the class.',
    topic: 'teaching',
    audience: ['teacher'],
    keywords: 'live quiz pin game kahoot leaderboard session revision host',
    needsComputer: true,
    sections: [
      {
        steps: [
          'Open the course **Overview** and choose **QuizWave**.',
          'Choose **Create Quiz**. Add multiple-choice or true/false questions and a time limit for each, then choose **Save Quiz**.',
          'Choose **Start session**. A PIN appears.',
          'Show the PIN on the board. Students enter it with a nickname.',
          'Choose **Start quiz** when everyone is in.',
        ],
      },
      { text: ['At the end you can download the results or play again. A QuizWave game is for practice. For a graded quiz, [create a quiz](/help/articles/create-a-quiz) in the course.'] },
    ],
    related: ['create-a-quiz', 'join-a-quizwave-game'],
  },
  {
    slug: 'answer-parents',
    title: 'Answer messages from parents',
    summary: 'Read and reply to parents in one place, without sharing your number.',
    topic: 'teaching',
    audience: ['teacher'],
    keywords: 'parent messages reply guardian close conversation chat',
    open: { label: 'Open parent messages', to: '/parent-messages' },
    sections: [
      {
        steps: [
          'Choose **Parents** in the menu.',
          'Open a conversation. Unread ones are marked.',
          'Write your answer and choose **Send reply**.',
          'Choose **Mark as closed** when it is settled. A new reply from you opens it again.',
        ],
      },
    ],
    related: ['class-register', 'message-a-teacher'],
  },
  {
    slug: 'schedule-a-meeting',
    title: 'Schedule an online meeting',
    summary: 'Add a video meeting to a course so students can join from it.',
    topic: 'teaching',
    audience: ['teacher'],
    keywords: 'video call zoho online class live lecture recording join link',
    sections: [
      {
        steps: [
          'Create the meeting in Zoho Meeting and copy its join link.',
          'Open the course, choose **Meetings**, then **Schedule**.',
          'Enter a title, the time and the join link.',
          'Choose **Create Meeting**. Students see it under **Upcoming Meetings** and choose **Join**.',
        ],
      },
      { text: ['Afterwards, choose **Add Recording** to give students the recording link.'] },
    ],
    related: ['post-an-announcement', 'timetable-and-calendar'],
  },
];
