import type {Metadata} from 'next';
import './globals.css';
export const metadata:Metadata={title:'Engreen · Energy Studio',description:'Transparent energy-system sizing, dispatch, business plans and bills of quantities.',icons:{icon:'/favicon.svg'}};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="en"><body>{children}</body></html>;}
