import { Navigate, useSearchParams } from "react-router-dom";

/** /parent/login и /room/login към /login?role=... (запазва останалите query параметри). */
export default function LoginRoleRedirect({ role }) {
  const [searchParams] = useSearchParams();
  const next = new URLSearchParams(searchParams);
  next.set("role", role);
  const qs = next.toString();
  return <Navigate to={qs ? `/login?${qs}` : `/login?role=${role}`} replace />;
}
