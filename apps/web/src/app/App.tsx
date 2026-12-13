import { RouterProvider, createBrowserRouter } from 'react-router';
import { Providers } from './providers';
import { AppRoutes, RouteLoadError } from './router';
const router = createBrowserRouter([
  { path: '*', element: <AppRoutes />, errorElement: <RouteLoadError /> },
]);

export function App() {
  return (
    <Providers>
      <RouterProvider router={router} />
    </Providers>
  );
}
