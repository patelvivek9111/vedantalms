import React, { useEffect, useState } from 'react';
import { getAnnouncements } from '../../services/announcementService';
import AnnouncementDetailModal from '../announcements/AnnouncementDetailModal';
import { ms } from '../../styles/ms';

interface LatestAnnouncementsProps {
  courseId: string;
  numberOfAnnouncements: number;
}

interface Announcement {
  _id: string;
  title: string;
  body: string;
  createdAt: string;
  author: {
    firstName: string;
    lastName: string;
  };
  options?: {
    allowComments?: boolean;
    requirePostBeforeSeeingReplies?: boolean;
    allowLiking?: boolean;
  };
}

const LatestAnnouncements: React.FC<LatestAnnouncementsProps> = ({
  courseId,
  numberOfAnnouncements
}) => {
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedAnnouncement, setSelectedAnnouncement] = useState<Announcement | null>(null);
  const [showDetailModal, setShowDetailModal] = useState(false);

  useEffect(() => {
    const fetchAnnouncements = async () => {
      try {
        setLoading(true);
        const data = await getAnnouncements(courseId);
        // Take only the latest announcements based on numberOfAnnouncements
        const latestAnnouncements = data.slice(0, numberOfAnnouncements);
        setAnnouncements(latestAnnouncements);
      } catch (err) {
        setError('Failed to load announcements');
      } finally {
        setLoading(false);
      }
    };

    fetchAnnouncements();
  }, [courseId, numberOfAnnouncements]);

  const handleAnnouncementClick = (announcement: Announcement) => {
    setSelectedAnnouncement(announcement);
    setShowDetailModal(true);
  };

  const handleCloseModal = () => {
    setShowDetailModal(false);
    setSelectedAnnouncement(null);
  };

  if (loading) {
    return (
      <section aria-busy="true" aria-label="Loading announcements">
        <h2 className="mb-3 text-[21px] font-semibold">Latest announcements</h2>
        <div className={`${ms.sheet} divide-y divide-ms-line`}>
          {[...Array(numberOfAnnouncements)].map((_, i) => (
            <div key={i} className="animate-pulse space-y-2 px-5 py-4 motion-reduce:animate-none">
              <div className="h-4 w-2/3 rounded bg-ms-sunk" />
              <div className="h-4 w-full rounded bg-ms-sunk" />
            </div>
          ))}
        </div>
      </section>
    );
  }

  if (error) {
    return (
      <section>
        <h2 className="mb-3 text-[21px] font-semibold">Latest announcements</h2>
        <p role="alert" className="text-[16px] text-red-700 dark:text-red-300">{error}</p>
      </section>
    );
  }

  if (announcements.length === 0) {
    return (
      <section>
        <h2 className="mb-2 text-[21px] font-semibold">Latest announcements</h2>
        <p className="text-[16px] text-ms-muted">No announcements yet.</p>
      </section>
    );
  }

  const formatTimeAgo = (dateString: string) => {
    const date = new Date(dateString);
    const now = new Date();
    const diffInHours = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60));
    
    if (diffInHours < 1) return 'Just now';
    if (diffInHours < 24) return `${diffInHours}h ago`;
    if (diffInHours < 48) return 'Yesterday';
    return date.toLocaleDateString('en-US', { 
      month: 'short', 
      day: 'numeric',
      year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined
    });
  };

  return (
    <>
      <section>
        <h2 className="mb-3 text-[21px] font-semibold">Latest announcements</h2>
        <ul className={`${ms.sheet} divide-y divide-ms-line`}>
          {announcements.map((announcement) => (
            <li key={announcement._id}>
              <button
                type="button"
                className={`${ms.listRow} flex-col items-stretch gap-1`}
                onClick={() => handleAnnouncementClick(announcement)}
              >
                <span className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <span className="text-[17px] font-semibold">{announcement.title}</span>
                  <span className="text-[15px] text-ms-muted">{formatTimeAgo(announcement.createdAt)}</span>
                </span>
                <span className="line-clamp-2 text-[16px] leading-snug text-ms-muted">
                  {(() => {
                    const plain = String(announcement.body ?? '').replace(/<[^>]+>/g, '');
                    return plain.substring(0, 200) + (plain.length > 200 ? '...' : '');
                  })()}
                </span>
                <span className="text-[15px] text-ms-muted">
                  {announcement.author.firstName} {announcement.author.lastName}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      {/* Announcement Detail Modal */}
      <AnnouncementDetailModal
        isOpen={showDetailModal}
        onClose={handleCloseModal}
        announcement={selectedAnnouncement}
      />
    </>
  );
};

export default LatestAnnouncements; 