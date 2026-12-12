import { Link } from 'react-router-dom'
import { Brand } from '../components/UI'
export default function NotFoundPage() {
  return (
    <main className="center-page">
      <Brand />
      <div className="login-card">
        <p className="eyebrow">404</p>
        <h1>Page not found</h1>
        <p>Check the link from the clinic or open the queue board from the home page.</p>
        <Link className="primary-button" to="/">
          Go home
        </Link>
      </div>
    </main>
  )
}
