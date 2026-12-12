

import React, { useEffect, useRef } from 'react';
import Button from './Button';
import { VIETNAMESE } from '../../constants';

interface OffCanvasPanelProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  position?: 'left' | 'right';
  leftHeaderElement?: React.ReactNode;
}

const OffCanvasPanel: React.FC<OffCanvasPanelProps> = ({ 
  isOpen, 
  onClose, 
  title, 
  children, 
  position = 'right',
  leftHeaderElement
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const handleEscKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCloseRef.current();
      }
    };

    if (isOpen) {
      document.addEventListener('keydown', handleEscKey);
    }

    return () => {
      document.removeEventListener('keydown', handleEscKey);
    };
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      const activeTag = document.activeElement?.tagName;
      const isInputFocused = activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT';
      if (!isInputFocused) {
        panelRef.current?.focus();
      }
    }
    wasOpenRef.current = isOpen;
  }, [isOpen]);

  const panelPositionClass = position === 'left' ? 'left-0' : 'right-0';
  
  // Base classes for the panel
  const basePanelClasses = `fixed top-0 ${panelPositionClass} h-full w-full max-w-md bg-gray-800 shadow-2xl z-[9995] flex flex-col text-gray-100 transition-transform duration-300 ease-in-out`;

  // Transform classes based on open state and position
  const transformClasses = isOpen 
    ? 'translate-x-0' 
    : (position === 'left' ? '-translate-x-full' : 'translate-x-full');

  // Visibility class - use 'hidden' when not open
  const visibilityClass = isOpen ? '' : 'hidden';

  return (
    <>
      {/* Overlay */}
      <div 
        className={`fixed inset-0 bg-black/70 z-[9990] transition-opacity duration-300 ease-in-out ${isOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
        onClick={onClose}
        aria-hidden="true"
      />
      
      {/* Panel */}
      <div
        ref={panelRef}
        className={`${basePanelClasses} ${transformClasses} ${visibilityClass}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="offcanvas-title"
        tabIndex={-1}
      >
        <div className="flex justify-between items-center p-4 border-b border-gray-700 bg-gray-800 flex-shrink-0 relative z-10">
          <div className="flex items-center gap-2 min-w-0">
            {leftHeaderElement}
            <h2 id="offcanvas-title" className="text-xl font-semibold text-indigo-400 truncate">{title}</h2>
          </div>
          <Button 
            onClick={onClose} 
            variant="ghost" 
            size="sm" 
            aria-label={VIETNAMESE.closeButton}
            className="text-gray-300 hover:text-white hover:bg-gray-700/60 p-2 rounded-lg flex-shrink-0 cursor-pointer min-w-[44px] min-h-[44px] flex items-center justify-center relative z-20"
            type="button"
          >
             <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-6 h-6">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </Button>
        </div>
        <div className="p-4 flex-grow overflow-y-auto custom-scrollbar">
          {children}
        </div>
      </div>
    </>
  );
};

export default OffCanvasPanel;