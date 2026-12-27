import React, { useState, useEffect } from 'react';
import { getMemoryAuthToken, authFetchInit } from '../utils/authToken';
import { useParams, useNavigate } from 'react-router-dom';
import { useModule } from '../contexts/ModuleContext';
import { useAuth } from '../contexts/AuthContext';
import axios from 'axios';
import { API_URL } from '../config';
import { MobileAppShell } from '../components/common/MobileAppShell';
import { ms } from '../styles/ms';
import '../styles/msTheme.css';

const ModuleEditPage: React.FC = () => {
  const { moduleId } = useParams<{ moduleId: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { updateModule } = useModule();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    title: '',
    description: ''
  });
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const fetchModule = async () => {
      if (!moduleId) return;
      
      try {
        const token = getMemoryAuthToken();
        const response = await axios.get(`${API_URL}/api/modules/view/${moduleId}`, {
          headers: { Authorization: `Bearer ${token}` }
        });

        if (response.data.success) {
          const moduleData = response.data.data;
          setFormData({
            title: moduleData.title,
            description: moduleData.description || ''
          });
        } else {
          setError('Failed to load module data');
        }
      } catch (err: any) {
        setError(err.response?.data?.message || 'Error loading module');
      } finally {
        setLoading(false);
      }
    };

    fetchModule();
  }, [moduleId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!moduleId) return;

    setIsSubmitting(true);
    setError(null);

    try {
      // Get the course ID from the module data
      const token = getMemoryAuthToken();
      const moduleResponse = await axios.get(`${API_URL}/api/modules/view/${moduleId}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      
      if (!moduleResponse.data.success) {
        throw new Error('Failed to get module data');
      }

      const courseId = moduleResponse.data.data.course._id || moduleResponse.data.data.course;
      
      // Update the module
      await updateModule(moduleId, formData, courseId);
      navigate(-1); // Go back to previous page after successful update
    } catch (err: any) {
      setError(err.response?.data?.message || 'Error updating module');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center items-center min-h-screen">
        <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-ms-accent"></div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="max-w-2xl mx-auto p-3 sm:p-4 lg:p-6">
        <div className="bg-red-100 dark:bg-red-900/20 border border-red-400 dark:border-red-800 text-red-700 dark:text-red-400 px-3 sm:px-4 py-2 sm:py-3 rounded relative text-sm sm:text-base" role="alert">
          <strong className="font-bold">Error: </strong>
          <span className="block sm:inline">{error}</span>
        </div>
        <button
          onClick={() => navigate(-1)}
          className="mt-4 px-4 py-2 bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 rounded hover:bg-gray-200 dark:hover:bg-gray-700"
        >
          Go Back
        </button>
      </div>
    );
  }

  if (!user || (user.role !== 'teacher' && user.role !== 'admin')) {
    return (
      <div className="max-w-2xl mx-auto p-6">
        <div className="bg-yellow-100 dark:bg-yellow-900/20 border border-yellow-400 dark:border-yellow-800 text-yellow-700 dark:text-yellow-300 px-4 py-3 rounded relative" role="alert">
          <strong className="font-bold">Access Denied: </strong>
          <span className="block sm:inline">You don't have permission to edit modules.</span>
        </div>
        <button
          onClick={() => navigate(-1)}
          className="mt-4 px-4 py-2 bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 rounded hover:bg-gray-200 dark:hover:bg-gray-700"
        >
          Go Back
        </button>
      </div>
    );
  }

  return (
    <MobileAppShell title="Edit Module" backButtonPath="/courses">
    <div className="ms-theme ms-app ms-app-page mx-auto max-w-2xl bg-ms-page p-3 text-ms-ink sm:p-4 lg:p-6">
      <div>
        <h1 className="ms-display mb-4 hidden text-[32px] lg:block sm:mb-6">Edit Module</h1>
        
        <form onSubmit={handleSubmit} className="space-y-4 sm:space-y-6">
          <div>
            <label htmlFor="title" className={ms.label}>
              Title
            </label>
            <input
              type="text"
              id="title"
              value={formData.title}
              onChange={(e) => setFormData({ ...formData, title: e.target.value })}
              required
              className={ms.input}
            />
          </div>

          <div>
            <label htmlFor="description" className={ms.label}>
              Description
            </label>
            <textarea
              id="description"
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              rows={4}
              className={ms.input}
            />
          </div>

          <div className="flex flex-col justify-end gap-2 sm:flex-row">
            <button
              type="button"
              onClick={() => navigate(-1)}
              className={`${ms.btnSecondary} w-full sm:w-auto`}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className={`${ms.btnPrimary} w-full sm:w-auto`}
            >
              {isSubmitting ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
    </MobileAppShell>
  );
};

export default ModuleEditPage; 