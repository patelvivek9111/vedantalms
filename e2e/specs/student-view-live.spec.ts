/**
 * Playwright browser E2E for Instructor Student View (CAP-009 Phase 7).
 *
 * Requires:
 * - API with STUDENT_VIEW_ENABLED=true
 * - For full UI enter path: Vite with VITE_STUDENT_VIEW=true
 *   (npm run test:e2e:student-view sets E2E_STUDENT_VIEW=1 so a fresh Vite picks it up)
 *
 * Covers browser must-pass: MP-1, MP-2, MP-5, MP-8 (+ banner on nested assignment route).
 */
import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import {
  apiURL,
  appBaseURL,
  teacher,
  getAuthToken,
  getMathCourseId,
  clearSession,
} from '../helpers/live-auth';

test.describe.serial('Student View — browser live (Phase 7)', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  let courseId = '';
  let assignmentId = '';
  /** How the current browser session entered SV (reset per test via ensureInStudentView). */
  let enteredVia: 'ui' | 'api' | null = null;

  /**
   * Seed auth without page.addInitScript. Sticky init scripts re-apply on every
   * navigation and fight Leave (instructor JWT) / API-enter (SV JWT) token swaps.
   */
  async function loginTeacher(page: Page) {
    const login = await page.request.post(`${appBaseURL}/api/auth/login`, {
      data: { email: teacher.email, password: teacher.password },
    });
    expect(login.ok(), await login.text()).toBeTruthy();
    const { token } = await login.json();
    const cookieUrl = new URL(appBaseURL);
    await page.context().clearCookies();
    await page.context().addCookies([
      {
        name: 'lms_auth',
        value: token,
        domain: cookieUrl.hostname,
        path: '/',
        httpOnly: true,
        secure: cookieUrl.protocol === 'https:',
        sameSite: 'Lax',
      },
    ]);
    await page.goto('/login', { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.evaluate((authToken: string) => {
      sessionStorage.setItem('lms_auth_token', authToken);
    }, token as string);
    await page.goto('/dashboard', { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.waitForURL('**/dashboard', { timeout: 30_000 });
    await expect(page.locator('#main-content, main').first()).toBeVisible({ timeout: 30_000 });
  }

  test.beforeAll(async ({ request }) => {
    courseId = getMathCourseId();
    const teacherToken = await getAuthToken(request, teacher);

    const status = await request.get(`${apiURL}/api/courses/${courseId}/student_view`, {
      headers: { Authorization: `Bearer ${teacherToken}` },
    });
    if (status.status() === 403 || status.status() === 404) {
      test.skip(
        true,
        'API Student View disabled (STUDENT_VIEW_ENABLED). Enable on the API and re-run.'
      );
    }
    expect(status.ok(), await status.text()).toBeTruthy();

    // Ensure no leftover active SV session from a prior run.
    if ((await status.json())?.data?.active) {
      await request.delete(`${apiURL}/api/courses/${courseId}/student_view`, {
        headers: { Authorization: `Bearer ${teacherToken}` },
      });
    }

    const modulesRes = await request.get(`${apiURL}/api/courses/${courseId}/modules`, {
      headers: { Authorization: `Bearer ${teacherToken}` },
    });
    expect(modulesRes.ok(), await modulesRes.text()).toBeTruthy();
    const modulesBody = await modulesRes.json();
    const modules = Array.isArray(modulesBody) ? modulesBody : modulesBody.data || [];
    const moduleId = modules[0]?._id;
    expect(moduleId, 'Course needs a module for SV assignment navigation').toBeTruthy();

    const now = Date.now();
    const create = await request.post(`${apiURL}/api/assignments`, {
      headers: { Authorization: `Bearer ${teacherToken}` },
      multipart: {
        title: `SV E2E peek ${now}`,
        description: 'Ephemeral assignment for Student View browser E2E.',
        moduleId: String(moduleId),
        totalPoints: '5',
        isOfflineAssignment: 'true',
        gradeReleaseMode: 'manual',
        availableFrom: new Date(now - 86_400_000).toISOString(),
        dueDate: new Date(now + 86_400_000 * 14).toISOString(),
        questions: JSON.stringify([{ type: 'text', text: 'Say hello', points: 5 }]),
      },
    });
    expect(create.ok(), await create.text()).toBeTruthy();
    assignmentId = (await create.json())._id;
    await request.patch(`${apiURL}/api/assignments/${assignmentId}/publish`, {
      headers: { Authorization: `Bearer ${teacherToken}` },
    });
  });

  test.afterAll(async ({ request }) => {
    const teacherToken = await getAuthToken(request, teacher).catch(() => null);
    if (!teacherToken) return;
    // Leave SV if still active
    await request
      .delete(`${apiURL}/api/courses/${courseId}/student_view`, {
        headers: { Authorization: `Bearer ${teacherToken}` },
      })
      .catch(() => undefined);
    if (assignmentId) {
      await request
        .delete(`${apiURL}/api/assignments/${assignmentId}`, {
          headers: { Authorization: `Bearer ${teacherToken}` },
        })
        .catch(() => undefined);
    }
  });

  async function seedSvTokenCookie(page: Page, token: string) {
    const cookieUrl = new URL(appBaseURL);
    await page.context().clearCookies();
    await page.context().addCookies([
      {
        name: 'lms_auth',
        value: token,
        domain: cookieUrl.hostname,
        path: '/',
        httpOnly: true,
        secure: cookieUrl.protocol === 'https:',
        sameSite: 'Lax',
      },
    ]);
    await page.goto('/login', { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.evaluate((authToken: string) => {
      sessionStorage.setItem('lms_auth_token', authToken);
    }, token);
  }

  /**
   * Each test gets a fresh browser context — re-enter SV every time.
   * Prefer UI control when VITE_STUDENT_VIEW is on; otherwise API act-as token.
   */
  async function ensureInStudentView(page: Page, request: APIRequestContext): Promise<'ui' | 'api'> {
    await loginTeacher(page);
    await page.goto(`/courses/${courseId}/overview`, {
      waitUntil: 'domcontentloaded',
      timeout: 60_000,
    });

    if (await page.getByTestId('student-view-banner').isVisible().catch(() => false)) {
      enteredVia = enteredVia || 'ui';
      return enteredVia;
    }

    const overviewBtn = page.getByTestId('view-as-student');
    const chromeBtn = page.getByTestId('view-as-student-chrome');
    const control = page
      .locator('[data-testid="view-as-student"], [data-testid="view-as-student-chrome"]')
      .first();
    const uiReady = await control
      .waitFor({ state: 'visible', timeout: 15_000 })
      .then(() => true)
      .catch(() => false);

    if (uiReady) {
      const btn = (await overviewBtn.isVisible().catch(() => false)) ? overviewBtn : chromeBtn;
      await btn.click();
      await expect(page.getByTestId('student-view-banner')).toBeVisible({ timeout: 30_000 });
      enteredVia = 'ui';
      return 'ui';
    }

    const teacherToken = await getAuthToken(request, teacher);
    // End any prior instructor session then enter fresh.
    await request
      .delete(`${apiURL}/api/courses/${courseId}/student_view`, {
        headers: { Authorization: `Bearer ${teacherToken}` },
      })
      .catch(() => undefined);
    const enter = await request.post(`${apiURL}/api/courses/${courseId}/student_view`, {
      headers: { Authorization: `Bearer ${teacherToken}` },
    });
    expect(enter.ok(), await enter.text()).toBeTruthy();
    const body = await enter.json();
    const svToken = body.data?.token || body.token;
    expect(svToken, 'enter Student View should return token').toBeTruthy();
    await seedSvTokenCookie(page, svToken);
    await page.goto(`/courses/${courseId}/overview`, {
      waitUntil: 'domcontentloaded',
      timeout: 60_000,
    });
    await expect(page.getByTestId('student-view-banner')).toBeVisible({ timeout: 30_000 });
    enteredVia = 'api';
    return 'api';
  }

  test('MP-1: enter shows Student View banner and hides Gradebook nav', async ({
    page,
    request,
  }) => {
    const via = await ensureInStudentView(page, request);
    await expect(page.getByTestId('student-view-banner')).toContainText(/Student View \(Test Student\)/i);

    const gradebookLink = page.locator('a, button').filter({ hasText: /^Gradebook$/i });
    await expect(gradebookLink).toHaveCount(0);

    await expect(page.getByTestId('view-as-student')).toHaveCount(0);
    await expect(page.getByTestId('view-as-student-chrome')).toHaveCount(0);

    test.info().annotations.push({ type: 'enterVia', description: via });
  });

  test('MP-5 / nested route: banner stays on assignment view', async ({ page, request }) => {
    await ensureInStudentView(page, request);
    await page.goto(`/assignments/${assignmentId}/view`, {
      waitUntil: 'domcontentloaded',
      timeout: 60_000,
    });
    await expect(page.getByTestId('student-view-banner')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('heading', { name: /SV E2E peek/i })).toBeVisible({
      timeout: 20_000,
    });
  });

  test('MP-8: Reset confirm dialog; cancel leaves history intact path', async ({
    page,
    request,
  }) => {
    await ensureInStudentView(page, request);
    await page.goto(`/courses/${courseId}/overview`, {
      waitUntil: 'domcontentloaded',
      timeout: 60_000,
    });
    await expect(page.getByTestId('student-view-banner')).toBeVisible({ timeout: 20_000 });

    await page.getByTestId('student-view-reset').click();
    await expect(page.getByText(/Reset Test Student\?/i)).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: /^Cancel$/i }).click();
    await expect(page.getByText(/Reset Test Student\?/i)).toHaveCount(0);
    await expect(page.getByTestId('student-view-banner')).toBeVisible();
  });

  test('MP-2: Leave restores instructor; Student View control can return', async ({
    page,
    request,
  }) => {
    const via = await ensureInStudentView(page, request);
    await page.goto(`/courses/${courseId}/overview`, {
      waitUntil: 'domcontentloaded',
      timeout: 60_000,
    });
    await expect(page.getByTestId('student-view-banner')).toBeVisible({ timeout: 20_000 });

    await page.getByTestId('student-view-leave').click();
    await expect(page.getByTestId('student-view-banner')).toHaveCount(0, { timeout: 30_000 });
    await expect(page, 'Leave must not dump the instructor on the login screen').not.toHaveURL(
      /\/login/i,
      { timeout: 15_000 }
    );

    await page.goto(`/courses/${courseId}/gradebook`, {
      waitUntil: 'domcontentloaded',
      timeout: 60_000,
    });
    await expect(page).not.toHaveURL(/\/login/i);
    await expect(page.getByRole('heading', { name: /Gradebook/i })).toBeVisible({
      timeout: 20_000,
    });

    await page.goto(`/courses/${courseId}/overview`, {
      waitUntil: 'domcontentloaded',
      timeout: 60_000,
    });
    await expect(page).not.toHaveURL(/\/login/i);
    await expect(page.getByTestId('student-view-banner')).toHaveCount(0);

    if (via === 'ui' || process.env.E2E_STUDENT_VIEW === '1' || process.env.VITE_STUDENT_VIEW === 'true') {
      const control = page
        .locator('[data-testid="view-as-student"], [data-testid="view-as-student-chrome"]')
        .first();
      await expect(
        control,
        'After Leave, Student View control should return when FE flag is on'
      ).toBeVisible({ timeout: 20_000 });
    }

    const teacherToken = await getAuthToken(request, teacher);
    const status = await request.get(`${apiURL}/api/courses/${courseId}/student_view`, {
      headers: { Authorization: `Bearer ${teacherToken}` },
    });
    expect(status.ok()).toBeTruthy();
    expect((await status.json()).data?.active).toBe(false);

    await clearSession(page);
    enteredVia = null;
  });
});
