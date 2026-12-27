import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import { ToastProvider } from './components/Toast.jsx';

const Login = lazy(() => import('./pages/Login.jsx'));
const ExcelSheet = lazy(() => import('./pages/ExcelSheet.jsx'));

const Loader = () => (
  <div className="flex min-h-screen items-center justify-center bg-[#F3F4F6]">
    <Loader2 className="animate-spin text-[#107C41]" size={26} />
  </div>
);

function TenantGuard({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <Loader />;
  return user ? children : <Navigate to="/login" replace />;
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <BrowserRouter>
          <Suspense fallback={<Loader />}>
            <Routes>
              <Route path="/login" element={<Login />} />
              <Route
                path="/"
                element={
                  <TenantGuard>
                    <ExcelSheet />
                  </TenantGuard>
                }
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  );
}
