import type { Guide } from './types';

export const everyoneGuides: Guide[] = [
  {
    slug: 'find-your-school',
    title: 'Find your school’s sign-in page',
    summary: 'Search for your school or college by name or code, then sign in there.',
    topic: 'sign-in',
    audience: [],
    keywords: 'login log in website address code institution college where wrong school',
    sections: [
      {
        steps: [
          'Open [Find your school](/find-school).',
          'Type the name of your school or college, or its code. Two letters are enough to start.',
          'Choose your school from the list. Its own sign-in page opens.',
          'Enter the email address your school has for you, and your password.',
        ],
      },
      {
        heading: 'If your school is not in the list',
        points: [
          'Try one word from the name instead of the full name.',
          'Ask your teacher or the school office for the school code. It is short, and it finds the school directly.',
          'If the page shows a different school, choose **Find yours** above the sign-in form.',
        ],
      },
    ],
    image: { name: 'find-school', alt: 'The Find your school page with a school name typed in and one matching school listed' },
    related: ['reset-your-password', 'which-email-to-use', 'account-locked'],
  },
  {
    slug: 'reset-your-password',
    title: 'Reset a forgotten password',
    summary: 'Get a link by email and choose a new password.',
    topic: 'sign-in',
    audience: [],
    keywords: 'forgot lost change login log in link email reset cannot sign in',
    sections: [
      {
        steps: [
          'On your school’s sign-in page, choose **Forgot password?**',
          'Enter the email address you sign in with, then choose **Send reset link**.',
          'Open the email and follow the link. It works for 1 hour.',
          'Choose a new password with at least 8 characters, including a letter and a number.',
          'Sign in with the new password.',
        ],
      },
      {
        heading: 'If no email comes',
        points: [
          'Look in your spam or junk folder.',
          'Check that you typed the address your school has for you. The page gives the same message for an address it does not know, so that nobody can test which addresses exist.',
          'If your sign-in address is a school address that you cannot open, ask the school office to send you a new password link.',
        ],
      },
    ],
    image: { name: 'forgot-password', alt: 'The Forgot password page with an email address field and a Send reset link button' },
    related: ['account-locked', 'no-emails', 'which-email-to-use'],
  },
  {
    slug: 'which-email-to-use',
    title: 'Which email address to sign in with',
    summary: 'Use the address your school or college added, which may not be your personal one.',
    topic: 'sign-in',
    audience: [],
    keywords: 'username login id wrong email invalid credentials change email address',
    sections: [
      {
        text: [
          'Your school creates your account, so you sign in with the address the school entered. It can be a school address, such as one made for each student, or a personal address you gave the office.',
        ],
        points: [
          'Look for the message that invited you. It names the address.',
          'If you cannot find it, ask your teacher or the school office.',
          'You cannot change your sign-in address yourself. Ask a school admin to change it for you.',
        ],
      },
    ],
    related: ['find-your-school', 'activate-your-account', 'reset-your-password'],
  },
  {
    slug: 'activate-your-account',
    title: 'Open your account for the first time',
    summary: 'Use the link your school sent, or activate the account yourself if your school allows it.',
    topic: 'sign-in',
    audience: ['student', 'parent', 'teacher'],
    keywords: 'activate invitation invite new account first login register sign up set password expired link',
    sections: [
      {
        heading: 'If you have a link from your school',
        steps: [
          'Open the link in the email or message.',
          'Check that the name and email address are yours.',
          'Choose a password, then finish the form.',
          'Next time, sign in with that email address and password.',
        ],
      },
      {
        heading: 'If the link has expired',
        text: ['Ask the school office to send it again. Only the newest link works.'],
      },
      {
        heading: 'If you are a student without a link',
        text: [
          'Some schools let students [activate their own account](/activate) with their name, student ID and personal email. The page says so if your school does not offer it. In that case, ask the school office for a login.',
        ],
      },
    ],
    related: ['which-email-to-use', 'reset-your-password', 'parent-first-login'],
  },
  {
    slug: 'account-locked',
    title: 'Too many failed sign-in attempts',
    summary: 'Wait 15 minutes, then try again or reset your password.',
    topic: 'sign-in',
    audience: [],
    keywords: 'locked out blocked lockout wrong password attempts 15 minutes suspended',
    sections: [
      {
        text: [
          'After several wrong passwords, sign-in stops for 15 minutes. This protects your account from someone guessing.',
        ],
        steps: [
          'Wait 15 minutes. Trying again sooner does not help.',
          'If you are not sure of the password, [reset it](/help/articles/reset-your-password) instead of guessing.',
          'Check that Caps Lock is off, and use the eye button to see what you typed.',
        ],
      },
      {
        heading: 'If it says your account is suspended',
        text: ['Only your school can open it again. Contact the school office.'],
      },
    ],
    related: ['reset-your-password', 'protect-your-account'],
  },
  {
    slug: 'protect-your-account',
    title: 'Change your password or sign out everywhere',
    summary: 'Do this if someone else knows your password, or you left your account open on a shared computer.',
    topic: 'account',
    audience: [],
    keywords: 'security hacked stolen shared computer logout log out devices login activity',
    open: { label: 'Open account settings', to: '/account?section=settings' },
    sections: [
      {
        heading: 'Change your password',
        steps: [
          'Open **Account**, then **Settings**.',
          'Choose **Change password** and enter your current password and the new one.',
          'You are signed out on every device. Sign in again with the new password.',
        ],
      },
      {
        heading: 'Sign out on every device',
        text: ['In the same place, choose **Sign out everywhere**. Your password stays the same.'],
      },
      {
        heading: 'See who has signed in',
        text: [
          'Open **Account**, then **Login activity**. It lists each sign-in and failed try, with the browser and time. If you do not recognise one, change your password and tell your school.',
        ],
      },
    ],
    image: { name: 'account-settings', alt: 'Account settings with the light and dark choice, Change password and Sign out everywhere' },
    related: ['reset-your-password', 'change-your-profile'],
  },
  {
    slug: 'change-your-profile',
    title: 'Change your photo, name or appearance',
    summary: 'Edit your profile, and choose the light or dark look.',
    topic: 'account',
    audience: [],
    keywords: 'picture avatar dark mode light theme bio name profile',
    open: { label: 'Open your account', to: '/account' },
    sections: [
      {
        heading: 'Edit your profile',
        steps: [
          'Open **Account**.',
          'Choose **Add photo** to upload a picture, or **Edit profile** to change your details.',
          'Save your changes.',
        ],
      },
      {
        heading: 'Change how the app looks',
        text: ['Open **Account**, then **Settings**, and choose **Light** or **Dark**. This changes it only for you.'],
      },
      {
        heading: 'What the school keeps',
        text: [
          'Your sign-in email and your role are set by the school. If your name is wrong in your official student record, tell the school office, because the record is separate from your profile.',
        ],
      },
    ],
    related: ['choose-notifications', 'which-email-to-use'],
  },
  {
    slug: 'choose-notifications',
    title: 'Choose which notifications you get',
    summary: 'Turn each kind of notification on or off.',
    topic: 'account',
    audience: ['student', 'teacher', 'office', 'admin'],
    keywords: 'bell alerts mute stop too many messages turn off notification',
    open: { label: 'Open notification settings', to: '/account?section=notifications' },
    sections: [
      {
        steps: [
          'Open **Account**, then **Notifications**.',
          'Turn each kind on or off: grades, messages, announcements and meetings, enrolment updates, new submissions, and system alerts.',
          'Each change saves as you make it.',
        ],
      },
      {
        text: ['These settings decide what appears under the bell. Notices the whole school must see still arrive in your **Inbox**.'],
      },
    ],
    image: { name: 'notifications', alt: 'Notification settings with a switch for each kind of notification' },
    related: ['no-emails', 'send-a-message'],
  },
  {
    slug: 'phone-or-computer',
    title: 'What works on a phone, and what needs a computer',
    summary: 'Studying, messages and the parent app work on a phone. Building courses and office work need a computer.',
    topic: 'account',
    audience: [],
    keywords: 'mobile app android iphone tablet laptop download play store small screen use a computer',
    sections: [
      {
        text: ['MySl8te runs in your browser, so there is nothing to install. Open the same address on any device.'],
      },
      {
        heading: 'Works on a phone',
        points: [
          'Students: courses, assignments, quizzes, grades, messages and timetable',
          'Parents: everything in the parent app',
          'Teachers: the class register, messages, announcements and reading submissions',
        ],
      },
      {
        heading: 'Needs a computer',
        points: [
          'Creating courses, modules, assignments, quizzes and rubrics',
          'The full gradebook, and hosting a QuizWave game',
          'Peer reviews',
          'Office work, such as student records and fees',
          'All school admin work. Admin accounts can open only the help pages on a phone.',
        ],
      },
    ],
    related: ['page-not-loading', 'file-will-not-upload'],
  },
  {
    slug: 'send-a-message',
    title: 'Send a message',
    summary: 'Write to a teacher, a student or a whole class from your inbox.',
    topic: 'account',
    audience: ['student', 'teacher', 'office', 'admin'],
    keywords: 'email inbox contact teacher write chat attach compose',
    open: { label: 'Open your inbox', to: '/inbox' },
    sections: [
      {
        steps: [
          'Open **Inbox** and choose **New message**.',
          'Choose the course you share with the person.',
          'Start typing a name in **To**, or choose from the list. Teachers can also choose **Whole class**.',
          'Write a subject and your message. Attach files if you need to.',
          'Choose **Send message**.',
        ],
      },
      {
        heading: 'Writing to several people',
        text: [
          'Turn on **Send to each person separately** if they should not see each other’s replies. Leave it off for a shared conversation.',
        ],
      },
    ],
    image: { name: 'inbox', alt: 'The New message window with course, recipient, subject and message fields' },
    related: ['choose-notifications', 'answer-parents'],
  },
  {
    slug: 'no-emails',
    title: 'Emails from MySl8te do not arrive',
    summary: 'Check spam and your address, then ask your school to check its email settings.',
    topic: 'problems',
    audience: [],
    keywords: 'mail spam junk not received missing invitation reset link',
    sections: [
      {
        steps: [
          'Search your mailbox for “MySl8te” and for your school’s name, including the spam or junk folder.',
          'Check the address under **Account**. If it is wrong, ask a school admin to change it.',
          'If you use a school mailbox, ask whoever runs it whether it blocks outside messages.',
          'Look in your **Inbox** and under the bell inside MySl8te. Course messages always arrive there, even when no email is sent.',
        ],
      },
      {
        heading: 'If nobody at the school gets emails',
        text: ['A school admin can check the outgoing mail settings. See [Set up school email](/help/articles/set-up-email).'],
      },
    ],
    related: ['reset-your-password', 'choose-notifications', 'set-up-email'],
  },
  {
    slug: 'file-will-not-upload',
    title: 'A file will not upload',
    summary: 'Check the size and type, then try a smaller copy or a different connection.',
    topic: 'problems',
    audience: [],
    keywords: 'too large size limit mb attachment photo pdf error failed upload format not allowed heic',
    sections: [
      {
        steps: [
          'Check the size. Schools start with a limit of 10 MB a file, and each school can change it.',
          'Check the type. PDF, Word, JPG and PNG are accepted in most places. If the page lists types, use one of those.',
          'For photos, take the picture at a lower size, or put the pages into one PDF.',
          'Rename the file if its name has unusual symbols.',
          'Try again on a steady connection, and stay on the page until the file name shows as attached.',
        ],
      },
      {
        heading: 'If a deadline is close',
        text: ['Send your teacher a message before the deadline, and say what went wrong. Attach a photo of the error if you can.'],
      },
    ],
    related: ['submit-an-assignment', 'page-not-loading', 'contact-support'],
  },
  {
    slug: 'page-not-loading',
    title: 'A page is slow, blank or shows an error',
    summary: 'Reload, check the service status, then try another browser.',
    topic: 'problems',
    audience: [],
    keywords: 'not working down broken white screen loading forever error something went wrong refresh cache offline internet slow',
    sections: [
      {
        steps: [
          'Reload the page. If MySl8te has not been used for a while, it can take up to a minute to start.',
          'Look at the [service status](/help/status) to see if there is a known problem.',
          'Open another website to check your own connection.',
          'Close other tabs, or restart the browser.',
          'Try a different browser. MySl8te works best in a current version of Chrome, Edge, Firefox or Safari.',
        ],
      },
      {
        heading: 'If it keeps happening',
        text: [
          '[Contact support](/help/contact) and say what you were doing, what you saw, and roughly when. If the page shows an error reference, include it. A screenshot helps.',
        ],
      },
    ],
    related: ['file-will-not-upload', 'phone-or-computer', 'contact-support'],
  },
  {
    slug: 'contact-support',
    title: 'Contact support and follow your request',
    summary: 'Send a request, see who has it, and read the reply.',
    topic: 'problems',
    audience: [],
    keywords: 'help ticket report problem complaint contact phone email support reply status request number',
    sections: [
      {
        steps: [
          'Open [Contact support](/help/contact) and choose what it is about.',
          'Check the suggested guides. One of them may answer it straight away.',
          'Write what happened, and attach a screenshot if you have one.',
          'Send the request. You get a number, and the page says who will read it.',
        ],
      },
      {
        heading: 'Who answers',
        text: [
          'Your school’s office and admins see it first, because they can fix most things about accounts, classes and fees. They can pass it on to MySl8te when it needs a technical fix. If they do not answer in time, it goes to MySl8te by itself. Requests from school admins go straight to MySl8te.',
        ],
      },
      {
        heading: 'Read the reply',
        text: [
          'Open [Your requests](/help/requests). You can add more details, or mark the request as solved. If you wrote without signing in, use the private link you were given. Keep it, because anyone with that link can read the request.',
        ],
      },
      {
        heading: 'What to leave out',
        text: ['Never send your password. Support does not need it and will not ask for it.'],
      },
    ],
    image: { name: 'contact', alt: 'The Contact support form with a topic, summary and message filled in' },
    related: ['page-not-loading', 'reset-your-password'],
  },
];
