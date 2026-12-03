'use client';
import type {ReactNode} from 'react';
import {Popover} from '@base-ui/react/popover';

/** One help interaction for mouse, touch and keyboard, outside clipping tables. */
export default function InfoPopover({title,children}:{title:string;children:ReactNode}) {
 if(!children)return null;
 return <Popover.Root modal={false}>
  <Popover.Trigger type="button" className="info-trigger" aria-label={'Information: '+title} openOnHover delay={120} closeDelay={220}>
   <span aria-hidden="true">i</span>
  </Popover.Trigger>
  <Popover.Portal>
   <Popover.Positioner className="info-positioner" side="bottom" align="start" sideOffset={10} collisionPadding={16}>
    <Popover.Popup className="info-popup" initialFocus={false}>
     <div className="info-popup-header"><Popover.Title className="info-popup-title">{title}</Popover.Title><Popover.Close className="info-close" aria-label="Close explanation" type="button">×</Popover.Close></div>
     <div className="info-popup-body">{typeof children==='string'?children.split(/\n\s*\n/).map((paragraph,index)=><p key={index}>{paragraph}</p>):children}</div>
    </Popover.Popup>
   </Popover.Positioner>
  </Popover.Portal>
 </Popover.Root>;
}

/** A short visible cue; the complete explanation stays in the popover. */
export function HelpNote({title,label='How this works',children}:{title:string;label?:string;children:ReactNode}) {
 return <div className="help-note"><span>{label}</span><InfoPopover title={title}>{children}</InfoPopover></div>;
}
