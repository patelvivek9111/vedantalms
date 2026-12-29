import type { Guide } from './types';

export const setupGuides: Guide[] = [
  {
    slug: 'set-up-your-school',
    title: 'Set up your school: what to do first',
    summary: 'The order that saves the most work, from branding to the first notice.',
    topic: 'setup',
    audience: ['admin', 'office'],
    keywords: 'getting started checklist onboarding begin new school launch go live start',
    needsComputer: true,
    sections: [
      {
        heading: 'Before anyone signs in',
        steps: [
          '[Add your name, logo and colours](/help/articles/set-up-branding).',
          '[Set up school email](/help/articles/set-up-email), so that links and notices arrive.',
          'Turn on the office sections you use, and choose school or college, under **Office**, **Reports and setup**, **Office settings**.',
          '[Add office staff and teachers](/help/articles/add-staff-users).',
          'Add your [help contact details](/help/articles/answer-help-requests), so that people know whom to ask.',
        ],
      },
      {
        heading: 'Add the school’s data',
        steps: [
          '[Add terms](/help/articles/add-terms).',
          '[Set up classes and the timetable](/help/articles/set-up-timetable).',
          '[Import students](/help/articles/import-students) with their guardians.',
          '[Set up fees](/help/articles/set-up-fees) and add dues from your old system, if you use fees.',
        ],
      },
      {
        heading: 'Let people in',
        steps: [
          'Ask one teacher and one student to try it first.',
          '[Give students logins](/help/articles/give-students-logins).',
          '[Give parents access](/help/articles/give-parents-access).',
          '[Send a notice](/help/articles/send-a-circular) that says where to sign in.',
        ],
      },
    ],
    related: ['add-staff-users', 'import-students', 'set-up-branding'],
  },
  {
    slug: 'add-staff-users',
    title: 'Add teachers, office staff and admins',
    summary: 'Create each person’s login and choose what they can do.',
    topic: 'setup',
    audience: ['admin'],
    keywords: 'user role permission registrar account create teacher admin',
    needsComputer: true,
    open: { label: 'Open users', to: '/admin/users' },
    sections: [
      {
        steps: [
          'Open **Users** and choose **Add User**.',
          'Enter the name, email address and a first password.',
          'Choose the role.',
          'Choose **Create User**, then give the person their details privately. Ask them to change the password under **Account**, **Settings**.',
        ],
      },
      {
        heading: 'Which role to choose',
        points: [
          '**Teacher**: their own courses, registers and marks',
          '**Office staff**: student records, admissions, fees, notices and help requests',
          '**School admin**: everything, including users and settings. Give this to as few people as you can.',
          '**Student**: for students, it is better to [start from the student’s record](/help/articles/give-students-logins).',
        ],
      },
    ],
    image: { name: 'add-user', alt: 'The Create New User window with name, email, password and role' },
    related: ['suspend-a-user', 'give-students-logins', 'set-up-your-school'],
  },
  {
    slug: 'suspend-a-user',
    title: 'Stop someone from signing in',
    summary: 'Suspend an account when a person leaves. Their work stays.',
    topic: 'setup',
    audience: ['admin'],
    keywords: 'delete remove disable block teacher left deactivate restore',
    needsComputer: true,
    open: { label: 'Open users', to: '/admin/users' },
    sections: [
      {
        steps: ['Open **Users** and search for the person.', 'Choose **Suspend** in their row.', 'To let them back in, find them again and choose **Activate**.'],
      },
      {
        heading: 'Suspend or delete?',
        text: [
          'Suspend when someone leaves. Their courses, grades and messages stay in place. Delete only an account made by mistake, because deleting removes the person’s data and cannot be undone.',
        ],
      },
    ],
    related: ['add-staff-users', 'protect-your-account'],
  },
  {
    slug: 'set-up-branding',
    title: 'Add your school’s name, logo and colours',
    summary: 'Change what people see on the sign-in page and across the app.',
    topic: 'setup',
    audience: ['admin'],
    keywords: 'logo color colour theme background favicon tagline brand',
    needsComputer: true,
    open: { label: 'Open system settings', to: '/admin/settings' },
    sections: [
      {
        steps: [
          'Open **Settings**. In **General**, check the school’s name.',
          'Open **Branding** and choose a primary colour. Check that the sample button is easy to read.',
          'Upload the logo. A square PNG or SVG works best.',
          'Add a short name, a line of welcome text and a background for the sign-in page, if you want them.',
          'Choose **Save branding**. Everyone sees the change.',
        ],
      },
    ],
    image: { name: 'branding', alt: 'Branding settings with colours, a preview, sign-in page text and logo upload' },
    related: ['set-up-your-school', 'set-up-email'],
  },
  {
    slug: 'set-up-email',
    title: 'Set up school email',
    summary: 'Connect your mail server so that messages come from your school.',
    topic: 'setup',
    audience: ['admin'],
    keywords: 'smtp mail server host port gmail outlook sender not sending test',
    needsComputer: true,
    open: { label: 'Open system settings', to: '/admin/settings' },
    sections: [
      {
        steps: [
          'Ask your email provider for the SMTP host, port, username and password. Some providers need a separate app password.',
          'Open **Settings**, then **Email**, and enter them.',
          'Enter the address and name that people should see as the sender.',
          'Choose **Save Changes**.',
          'Choose **Test Email Configuration**.',
        ],
      },
      {
        heading: 'If the test fails',
        points: [
          'Check the port. Many providers use 587 or 465.',
          'Enter the password again. It is not shown after you save it.',
          'Check that the sender address belongs to the account you signed in with.',
        ],
      },
    ],
    related: ['no-emails', 'set-up-branding'],
  },
  {
    slug: 'sign-in-rules',
    title: 'Set password and sign-in rules',
    summary: 'Choose password length, how long people stay signed in, and when sign-in locks.',
    topic: 'setup',
    audience: ['admin'],
    keywords: 'security policy lockout attempts session timeout two factor mfa minimum length upload size limit file types',
    needsComputer: true,
    open: { label: 'Open system settings', to: '/admin/settings' },
    sections: [
      {
        steps: [
          'Open **Settings**, then **Security**.',
          'Set the minimum password length, and whether passwords need a letter and a number.',
          'Set how long a session lasts. It applies the next time someone signs in.',
          'Set how many failed tries are allowed, from 3 to 20. Sign-in then locks for 15 minutes.',
          'Choose **Save Changes**.',
        ],
      },
      { heading: 'Upload limits', text: ['The largest file size and the allowed file types are in **Settings**, **General**.'] },
      { heading: 'Two-factor sign-in', text: ['MySl8te does not have two-factor sign-in yet.'] },
    ],
    related: ['account-locked', 'suspend-a-user'],
  },
  {
    slug: 'answer-help-requests',
    title: 'Answer help requests from your school',
    summary: 'Reply to students, parents and staff, and pass on what you cannot fix.',
    topic: 'setup',
    audience: ['admin', 'office'],
    keywords: 'support desk ticket queue escalate assign priority tag late internal note phone call help desk',
    open: { label: 'Open the help desk', to: '/help/desk' },
    needsComputer: false,
    sections: [
      {
        steps: [
          'Open **Office**, then **Help desk**. On a phone, open Help, then **Help desk**. The request with the earliest due reply is first, and late ones are in red.',
          'Open a request. You see who asked, the page they were on and their other requests.',
          'Write a reply, or choose **Use a saved reply**. The person is told about your answer.',
          'Choose **Send and mark solved** when it is settled. The person can open it again by replying.',
        ],
      },
      {
        heading: 'See when someone needs a reply',
        text: ['The number on **Help** in the menu is how many requests are waiting. To get an email too, a school admin can add an address under **Hours and rules**.'],
      },
      {
        heading: 'When there are many requests',
        points: [
          'Use **Late**, **Nobody answering** and **Mine** to see one part of the list. Search finds a number, a name, an email address or words from the request.',
          'Select several requests to change who answers, the priority or a tag for all of them.',
          'If a colleague is writing on the same request, you see their name at the top.',
          'If someone sent the same problem twice, choose **Join with this one** beside their other request.',
        ],
      },
      {
        heading: 'Someone calls or visits',
        text: ['Choose **Write down a request**, find the person and write what happened. They can follow it under Your requests.'],
      },
      {
        heading: 'Notes and passing on',
        points: [
          'An internal note is seen only by the people answering. The person who asked never sees it.',
          'Choose **Send to MySl8te** for a fault or something you cannot change. Say what you have tried.',
          'A request that is late for 2 of your open days goes to MySl8te by itself. You still see it under **With MySl8te**.',
          'Requests from school admins are seen only by admins and go straight to MySl8te.',
        ],
      },
    ],
    image: { name: 'help-desk', alt: 'The help desk with a list of open requests from students and parents' },
    related: ['set-up-the-help-desk', 'contact-support'],
  },
  {
    slug: 'set-up-the-help-desk',
    title: 'Set up your school’s help desk',
    summary: 'Set opening hours and reply times, choose who answers what, and see how you are doing.',
    topic: 'setup',
    audience: ['admin'],
    keywords: 'support desk hours holidays sla reply time target saved replies template canned report monthly statistics auto close assign contact details',
    open: { label: 'Open hours and rules', to: '/help/desk?area=settings' },
    needsComputer: false,
    sections: [
      {
        heading: 'Hours and rules',
        steps: [
          'In the help desk, open **Hours and rules**.',
          'Choose your time zone, the days and times you are open, and your days off. Reply times count only while the desk is open.',
          'Set how fast each priority should get a reply.',
          'Choose who answers each topic, or share requests evenly.',
          'Choose **Save settings**.',
        ],
      },
      {
        heading: 'Saved replies',
        text: ['Under **Saved replies**, write the answers you give often. {name} becomes the first name of the person who asked, and {number} becomes the request number.'],
      },
      {
        heading: 'Reports',
        text: [
          'Under **Reports** you see how many people asked, how fast the first reply was, and how many said their problem was solved. Choose **Print or save as PDF** to share it. Last month’s report is ready at the start of each month.',
        ],
      },
      {
        heading: 'Show people how to reach you',
        text: ['Under **Contact details**, add a name, phone number, email address, office hours and up to six links. Everyone at the school sees them on the help page.'],
      },
    ],
    image: { name: 'help-desk-hours', alt: 'Opening hours, reply times and who answers each topic' },
    related: ['answer-help-requests', 'set-up-your-school'],
  },
];
