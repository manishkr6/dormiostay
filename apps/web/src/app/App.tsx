import { RouterProvider, createBrowserRouter } from 'react-router';
import { Providers } from './providers';
import { AppRoutes } from './router';
const router = createBrowserRouter([{ path: '*', element: <AppRoutes /> }]);

export function App() {
  return (
    <Providers>
      <RouterProvider router={router} />
    </Providers>
  );
}
