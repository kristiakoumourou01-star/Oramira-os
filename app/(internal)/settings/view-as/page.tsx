import { redirect } from 'next/navigation';

/** Η «Προβολή ως» γίνεται πλέον από το ματάκι σε κάθε υπάλληλο, στη σελίδα Staff. */
export default function ViewAsPage() {
  redirect('/settings/users');
}
