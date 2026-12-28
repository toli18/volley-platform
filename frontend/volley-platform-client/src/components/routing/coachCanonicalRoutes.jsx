import { Navigate, useLocation } from "react-router-dom";

import useCoachTouchLayout from "../../hooks/useCoachTouchLayout";
import { COACH_TOUCH_LAYOUT_QUERY } from "../../navigation/coachTouchLayout";

/** Coach touch layout query. Matches useIsCoachMobileShell. */
export const COACH_MOBILE_BREAKPOINT = COACH_TOUCH_LAYOUT_QUERY;

/**
 * Permanent redirect that keeps query string (bookmarks, ?athlete_id=, etc.).
 */
export function RedirectPreserveSearch({ to }) {
  const { search } = useLocation();
  return <Navigate to={`${to}${search}`} replace />;
}

/**
 * On narrow viewports send coaches to the canonical /coach/* route.
 * On desktop render the legacy page unchanged.
 */
export function CoachMobileCanonicalRedirect({ to, children }) {
  const isMobile = useCoachTouchLayout();
  const { search } = useLocation();
  if (isMobile) {
    return <Navigate to={`${to}${search}`} replace />;
  }
  return children;
}
