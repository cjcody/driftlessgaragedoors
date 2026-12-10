import React, { useEffect, useRef, useState } from 'react';

export default function QuoteSuccess({ quoteReference, onNewQuote }) {
  const heading = useRef(null);
  const [copyStatus, setCopyStatus] = useState('');

  useEffect(() => {
    heading.current?.focus();
  }, []);

  const copyReference = async () => {
    setCopyStatus('');
    try {
      await navigator.clipboard.writeText(quoteReference);
      setCopyStatus('Quote reference copied.');
    } catch {
      setCopyStatus('Could not copy the reference. Select the reference to copy it manually.');
    }
  };

  return (
    <section
      aria-labelledby="quote-success-heading"
      className="lg:col-span-2 bg-black border border-gray-800 p-8"
    >
      <div className="max-w-xl space-y-4">
        <div aria-hidden="true" className="inline-flex h-12 w-12 items-center justify-center border border-green-600 bg-green-900 text-green-100">
          <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor">
            <path d="m5 12 4 4L19 6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
        <h3 id="quote-success-heading" tabIndex={-1} ref={heading} className="text-2xl font-bold text-white">
          Thank you for your quote request!
        </h3>
        <p className="text-gray-200">Your request has been successfully submitted to Driftless Garage Doors.</p>
        <p className="text-gray-300">Our team will review your details and be in touch as soon as possible.</p>
        <div className="space-y-3 border border-gray-700 bg-gray-900 p-4">
          <dl>
            <dt className="text-sm font-medium text-gray-300">Quote reference</dt>
            <dd className="mt-1 break-all font-mono text-sm font-semibold text-white">{quoteReference}</dd>
          </dl>
          <button
            type="button"
            onClick={copyReference}
            className="border border-gray-500 px-4 py-2 font-semibold text-white hover:border-red-500 focus-visible:ring-2 focus-visible:ring-red-500"
          >
            Copy reference
          </button>
          <p role="status" className="text-sm text-gray-200">{copyStatus}</p>
          <p className="text-sm text-gray-300">Please keep this reference for your records.</p>
        </div>
        <button
          type="button"
          onClick={onNewQuote}
          className="w-full bg-red-600 px-5 py-3 font-bold text-white hover:bg-red-700 focus-visible:ring-2 focus-visible:ring-red-500 sm:w-auto"
        >
          Submit another quote
        </button>
      </div>
    </section>
  );
}
