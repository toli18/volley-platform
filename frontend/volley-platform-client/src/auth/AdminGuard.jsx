// src/auth/AdminGuard.jsx
import { Navigate } from "react-router-dom";
import { useAuth } from "./AuthContext";
import { isAdmin } from "../utils/auth";
import AdminLayout from "../components/admin/AdminLayout";

export default function AdminGuard() {
  const { user, loading } = useAuth();

  if (loading) {
    return <div style={{ padding: 16 }}>Проверка на достъп…</div>;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (!isAdmin()) {
    return (
      <div style={{ padding: 16 }}>
        <h2>Нямаш права за достъп</h2>
        <p>Тази секция е само за администратори.</p>
      </div>
    );
  }

  return (
    <div className="adminTheme">
      <AdminLayout />
    </div>
  );
}
