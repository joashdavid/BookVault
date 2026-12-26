import { redirect } from 'next/navigation';

/** The product root — authenticated users land on the dashboard. */
export default function RootPage() {
  redirect('/dashboard');
}
