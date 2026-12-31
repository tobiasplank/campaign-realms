/**
 * The head of an opened shop, of its cart and of its form upon the painting
 * (redesign of the shops): the way back, the title, one line and what stands
 * beside it. It takes the place of the page's own head (`data-own-head`).
 */
import type { ReactNode } from 'react';
import Button from '../base/Button';
import '../../styles/campaign.css';
import '../../styles/shops.css';

interface ShopHeadProps {
  title: ReactNode;
  line?: ReactNode;
  back?: { label: string; onBack: () => void };
  children?: ReactNode;
}

export default function ShopHead({ title, line, back, children }: ShopHeadProps) {
  return (
    <header className="realm-shop-head" data-own-head>
      <div className="realm-on-picture min-w-0 flex-1 space-y-1">
        {back && (
          <Button variant="ghost" size="sm" icon="arrow-left" className="-ml-2" onClick={back.onBack}>
            {back.label}
          </Button>
        )}
        <h1 className="realm-module-header__title">{title}</h1>
        {line && <div className="text-fg">{line}</div>}
      </div>
      {children && <div className="realm-picture-actions">{children}</div>}
    </header>
  );
}
