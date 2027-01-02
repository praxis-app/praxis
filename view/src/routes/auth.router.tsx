import { type RouteObject } from 'react-router-dom';
import { LoginPage } from '../pages/auth/login-page';
import { ChooseUsernamePage } from '@/pages/auth/choose-username-page';
import { SignUp } from '@/pages/auth/sign-up';
import { SsoCallbackPage } from '@/pages/auth/sso-callback-page';

export const authRouter: RouteObject = {
  path: '/auth',
  children: [
    {
      path: 'login',
      element: <LoginPage />,
    },
    {
      path: 'signup',
      element: <SignUp />,
    },
    {
      path: 'signup/:token',
      element: <SignUp />,
    },
    {
      path: 'sso/callback',
      element: <SsoCallbackPage />,
    },
    {
      path: 'username',
      element: <ChooseUsernamePage />,
    },
  ],
};
