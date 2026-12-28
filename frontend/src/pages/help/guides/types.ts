/** Who a guide is written for. People with other roles can still read it. */
export type Audience = 'student' | 'teacher' | 'parent' | 'office' | 'admin';

export type TopicId = 'sign-in' | 'account' | 'classwork' | 'teaching' | 'parents' | 'office' | 'setup' | 'problems';

/**
 * Text may hold `**names of buttons**` and `[links](/help/articles/...)`. Nothing else is formatted.
 */
export type GuideSection = {
  heading?: string;
  text?: string[];
  steps?: string[];
  points?: string[];
};

export type Guide = {
  slug: string;
  title: string;
  /** One sentence shown in lists and search results. */
  summary: string;
  topic: TopicId;
  /** Empty means it applies to everyone. */
  audience: Audience[];
  /** Words people might type that are not in the title. */
  keywords: string;
  sections: GuideSection[];
  /** The page this guide is about, offered to signed-in people with one of these roles. */
  open?: { label: string; to: string };
  /** Screenshot from the sample school, in public/help. */
  image?: { name: string; alt: string };
  needsComputer?: boolean;
  related: string[];
};
