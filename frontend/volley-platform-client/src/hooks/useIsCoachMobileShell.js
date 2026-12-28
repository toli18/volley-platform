import { useLocation } from "react-router-dom";

import useCoachTouchLayout from "./useCoachTouchLayout";

export function isCoachShellPath(pathname) {
  return pathname === "/coach" || pathname.startsWith("/coach/");
}

export default function useIsCoachMobileShell() {
  const isTouchLayout = useCoachTouchLayout();
  const { pathname } = useLocation();
  return isTouchLayout && isCoachShellPath(pathname);
}
