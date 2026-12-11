import React, { useState } from 'react';
import { ArrowLeftRight, Users } from 'lucide-react';
import { TransactionExplorerPage } from './TransactionExplorerPage';
import { EntityExplorerPage } from './EntityExplorerPage';

/** Unified Search page combining Transactions and Entity Explorer. */
export const SearchPage: React.FC = () => {
  const [tab, setTab] = useState<'transactions' | 'entities'>('transactions');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2 border-b-2 border-dashed border-black pb-3.5" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'transactions'}
          onClick={() => setTab('transactions')}
          className={`inline-flex items-center gap-2 px-5 py-2 rounded-full border-2 border-black font-mono text-xs font-bold uppercase transition-colors ${
            tab === 'transactions'
              ? 'bg-black text-white shadow-brutal-sm'
              : 'bg-white text-black hover:bg-black hover:text-white'
          }`}
        >
          <ArrowLeftRight className="h-3.5 w-3.5" />
          Transactions
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'entities'}
          onClick={() => setTab('entities')}
          className={`inline-flex items-center gap-2 px-5 py-2 rounded-full border-2 border-black font-mono text-xs font-bold uppercase transition-colors ${
            tab === 'entities'
              ? 'bg-black text-white shadow-brutal-sm'
              : 'bg-white text-black hover:bg-black hover:text-white'
          }`}
        >
          <Users className="h-3.5 w-3.5" />
          Entity Explorer
        </button>
      </div>

      {tab === 'transactions' ? <TransactionExplorerPage /> : <EntityExplorerPage />}
    </div>
  );
};
