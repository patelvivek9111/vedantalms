/** Leaves for a school's own sign-in page. The phone app replaces this file, see mobile/README.md. */
export async function goToSchoolSignIn(url: string): Promise<void> {
  window.location.href = url;
}
