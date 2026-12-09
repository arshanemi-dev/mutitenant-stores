import { DM_Sans, Inter, Manrope, Noto_Sans, Nunito, Open_Sans, Outfit, Plus_Jakarta_Sans, Poppins, Roboto } from 'next/font/google'

// Self-hosted by next/font (no layout jump, no Google request from the browser).
// Only Inter (the panel font) is preloaded; store fonts load when a store uses them.
export const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' })
export const poppins = Poppins({ subsets: ['latin'], weight: ['400', '500', '600', '700'], variable: '--font-poppins', display: 'swap', preload: false })
export const jakarta = Plus_Jakarta_Sans({ subsets: ['latin'], variable: '--font-jakarta', display: 'swap', preload: false })
export const dmsans = DM_Sans({ subsets: ['latin'], variable: '--font-dmsans', display: 'swap', preload: false })
export const nunito = Nunito({ subsets: ['latin'], variable: '--font-nunito', display: 'swap', preload: false })
export const outfit = Outfit({ subsets: ['latin'], variable: '--font-outfit', display: 'swap', preload: false })
export const manrope = Manrope({ subsets: ['latin'], variable: '--font-manrope', display: 'swap', preload: false })
export const roboto = Roboto({ subsets: ['latin'], weight: ['400', '500', '700'], variable: '--font-roboto', display: 'swap', preload: false })
export const opensans = Open_Sans({ subsets: ['latin'], variable: '--font-opensans', display: 'swap', preload: false })
export const notosans = Noto_Sans({ subsets: ['latin'], variable: '--font-notosans', display: 'swap', preload: false })

export const fontVariables = [inter, poppins, jakarta, dmsans, nunito, outfit, manrope, roboto, opensans, notosans].map((f) => f.variable).join(' ')
