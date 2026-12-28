import type { Guide } from './types';

export const parentGuides: Guide[] = [
  {
    slug: 'parent-first-login',
    title: 'Get your parent login',
    summary: 'The school office sends you a link. Set a password, and your child’s page opens.',
    topic: 'parents',
    audience: ['parent'],
    keywords: 'guardian mother father sign up register app access link child not linked',
    sections: [
      {
        steps: [
          'Ask the school office for parent app access. They need your correct email address or phone number on your child’s record.',
          'Open the link they send you. It works for 7 days.',
          'Choose a password, then choose **Open parent portal**.',
          'Next time, sign in on your school’s sign-in page with your email address and that password.',
        ],
      },
      {
        heading: 'More than one child',
        text: ['One login covers all your children at the school. If one is missing, ask the office to add you to that child’s record.'],
      },
      {
        heading: 'If it says your login is not linked to a child',
        text: ['Contact the school office. They link your login to your child’s record.'],
      },
    ],
    related: ['parent-app-tour', 'reset-your-password', 'which-email-to-use'],
  },
  {
    slug: 'parent-app-tour',
    title: 'What you can see about your child',
    summary: 'Notices, attendance, fees, report cards, timetable and more, in one place.',
    topic: 'parents',
    audience: ['parent'],
    keywords: 'parent app sections report card bus homework grades attendance consent conduct health',
    open: { label: 'Open the parent app', to: '/parent' },
    sections: [
      {
        text: ['If you have more than one child, choose the child at the top. Then choose a section:'],
        points: [
          '**Notices**: messages from the school',
          '**Fees**: what is due, what you paid, and receipts',
          '**Report card**: exam results and marks in each course',
          '**Conduct and health**: reports the school shared, and sick-room visits',
          '**Attendance** and **Timetable**: days present, and the week’s classes',
          '**Leave**: ask for a day off',
          '**Messages**: write to a teacher',
          '**Bus**, and **Hostel and library**: if your child uses them',
          '**Consent**: choices you make for your child, which you can change at any time',
        ],
      },
      {
        heading: 'If a report card is held',
        text: ['Some schools hold report cards while fees are overdue. Contact the school office about it.'],
      },
    ],
    image: { name: 'parent-app', alt: 'The parent app showing one child, today’s attendance and the list of sections' },
    related: ['ask-for-leave', 'message-a-teacher', 'see-fees'],
  },
  {
    slug: 'ask-for-leave',
    title: 'Ask for leave for your child',
    summary: 'Send the dates and reason to the class teacher.',
    topic: 'parents',
    audience: ['parent'],
    keywords: 'absent sick holiday day off absence apply leave',
    open: { label: 'Open the parent app', to: '/parent' },
    sections: [
      {
        steps: [
          'Open **Leave** and choose your child if you have more than one.',
          'Enter the first and last day.',
          'Choose the type and write a short reason.',
          'Choose **Send**. It goes to the class teacher.',
        ],
      },
      { text: ['The request shows as waiting until the teacher answers. You can cancel it while it is waiting.'] },
      { heading: 'If your child is ill right now', text: ['Phone the school as well. A teacher may not see the request before class starts.'] },
    ],
    related: ['message-a-teacher', 'parent-app-tour'],
  },
  {
    slug: 'message-a-teacher',
    title: 'Message your child’s teacher',
    summary: 'Write to the teacher of any course your child takes.',
    topic: 'parents',
    audience: ['parent'],
    keywords: 'contact teacher write talk chat question',
    open: { label: 'Open the parent app', to: '/parent' },
    sections: [
      {
        steps: [
          'Open **Messages** and choose **Message a teacher**.',
          'Choose the course, then write a subject and your message.',
          'Choose **Send**. The reply appears in the same place.',
        ],
      },
      { text: ['If the school closed a conversation, start a new one. For fees, records or logins, contact the school office instead.'] },
    ],
    related: ['ask-for-leave', 'contact-support'],
  },
  {
    slug: 'see-fees',
    title: 'See fees and print a receipt',
    summary: 'Check what is due, how to pay, and find old receipts.',
    topic: 'parents',
    audience: ['parent'],
    keywords: 'pay payment online bill due receipt money fee refund late',
    open: { label: 'Open the parent app', to: '/parent' },
    sections: [
      {
        steps: [
          'Open **Fees** and choose your child if you have more than one.',
          'Check **Due now** and the list of bills.',
          'If your school takes online payment, choose the **Pay** button and pay by UPI, card or net banking. If there is no such button, pay at the school office.',
          'Open a receipt under **Receipts** and choose **Print or save**.',
        ],
      },
      {
        heading: 'If an amount looks wrong',
        text: ['Contact the school’s fee office with the bill or receipt number. MySl8te does not set fees or hold your payment.'],
      },
    ],
    related: ['parent-app-tour', 'contact-support'],
  },
];
