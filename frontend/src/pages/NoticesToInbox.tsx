import React from 'react';
import { Navigate } from 'react-router-dom';

/** Old notice links open the Notices folder in Inbox. */
export default function NoticesToInbox() {
  return <Navigate to="/inbox?folder=notices" replace />;
}
