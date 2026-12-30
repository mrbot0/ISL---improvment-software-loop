import { useCompanyLook } from '../companyLook.js';
import { t as tr } from '../i18n.js';
import { PlaceLabel } from './Banners.jsx';
import { Logo } from './Logo.jsx';

/**
 * What is around the form of who signs in: the logo, what the company has to say, where to ask, and a picture beside it
 * where there is room for one. `trial`: it is shown inside a page, to who is writing it.
 */
export default function SignInFrame({ trial = false, children }) {
  const { text, links = [], picture } = useCompanyLook().signIn ?? {};
  const Page = trial ? 'div' : 'main';
  return (
    <div className={`grid min-h-screen bg-ink-950 ${picture ? 'lg:grid-cols-2' : ''}`}>
      <Page className="grid place-items-center px-4 py-8">
        <div className="w-full max-w-sm">
          <div className="mb-6 flex flex-wrap items-center justify-center gap-3">
            <Logo size={34} subtitle={tr('Improvement Software Loop')} />
            <PlaceLabel />
          </div>
          {text && <p className="mb-5 whitespace-pre-line break-words text-body leading-relaxed text-slate-300">{text}</p>}
          {children}
          {links.length > 0 && (
            <ul className="mt-5 flex flex-wrap justify-center gap-x-4 gap-y-2 text-body">
              {links.map((l) => (
                <li key={`${l.label} ${l.url}`} className="min-w-0"><a className="inline-block min-h-[1.5rem] break-words text-slate-400 underline hover:text-white" href={l.url} {...(l.url.startsWith('https:') && { target: '_blank', rel: 'noreferrer' })}>{l.label}</a></li>
              ))}
            </ul>
          )}
        </div>
      </Page>
      {/* It says nothing that the page does not say: who does not see it misses nothing. On a phone it is not even loaded. */}
      {picture && <div className="relative hidden lg:block"><img src={picture} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" /></div>}
    </div>
  );
}
