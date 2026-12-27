import React, { useState } from 'react';
import { getImageUrl } from '../../services/api';
import { getInitials } from './inboxUtils';

/** Photo, or initials when there is none or it fails to load. Decorative: the name is always next to it. */
const PersonAvatar: React.FC<{ person: any; className?: string }> = ({ person, className = 'h-10 w-10' }) => {
  const picture: string | undefined = person?.profilePicture;
  const [failedPicture, setFailedPicture] = useState<string | null>(null);

  return (
    <span
      className={`flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-ms-line bg-ms-page text-[14px] font-semibold text-ms-accent ${className}`}
      aria-hidden
    >
      {picture && failedPicture !== picture ? (
        <img
          src={picture.startsWith('http') ? picture : getImageUrl(picture)}
          alt=""
          className="h-full w-full object-cover"
          onError={() => setFailedPicture(picture)}
        />
      ) : (
        getInitials(person)
      )}
    </span>
  );
};

export default PersonAvatar;
