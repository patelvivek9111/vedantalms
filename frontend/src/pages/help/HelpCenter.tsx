import React from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { PrivateRoute } from '../../components/common/PrivateRoute';
import { DeskNewRequest } from './desk/DeskNewRequest';
import { HelpArticle } from './HelpArticle';
import { HelpContact } from './HelpContact';
import { HelpHome } from './HelpHome';
import { HelpLayout } from './HelpLayout';
import { HelpRequests } from './HelpRequests';
import { HelpStatus } from './HelpStatus';
import { HelpTrack } from './HelpTrack';
import { RequestPage } from './RequestPage';
import { SupportDesk } from './desk/SupportDesk';

/** Everything under /help. Guides, contact, tracking and status work without signing in. */
export function HelpCenter() {
  return (
    <Routes>
      <Route element={<HelpLayout />}>
        <Route index element={<HelpHome />} />
        <Route path="articles/:slug" element={<HelpArticle />} />
        <Route path="contact" element={<HelpContact />} />
        <Route path="track" element={<HelpTrack />} />
        <Route path="status" element={<HelpStatus />} />
        <Route path="requests" element={<PrivateRoute><HelpRequests /></PrivateRoute>} />
        <Route path="requests/:id" element={<PrivateRoute><RequestPage /></PrivateRoute>} />
        <Route
          path="desk"
          element={
            <PrivateRoute allowedRoles={['admin', 'registrar', 'platform_admin']}>
              <SupportDesk />
            </PrivateRoute>
          }
        />
        <Route
          path="desk/new"
          element={
            <PrivateRoute allowedRoles={['admin', 'registrar', 'platform_admin']}>
              <DeskNewRequest />
            </PrivateRoute>
          }
        />
        <Route path="desk/:id" element={<PrivateRoute><RequestPage /></PrivateRoute>} />
        <Route path="*" element={<Navigate to="/help" replace />} />
      </Route>
    </Routes>
  );
}
