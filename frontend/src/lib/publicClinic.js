// Public directory entry only. Queue state and staff access always come from the API.
export function publicClinic(origin, apiBase) {
  if (origin !== 'https://queuelite.vercel.app' || apiBase !== '') return null

  return {
    name: 'Dev Eye Care',
    slug: 'dev-eye-care',
    doctor_name: 'Dr. Sachin Dev',
    address: 'Near Willsonia School 19, Shanker Vihar Colony, Civil Lines, Moradabad, Uttar Pradesh 244001',
    phone: '+919368444330',
    maps_url: 'https://maps.google.com/?q=Dev+Eye+Care+Civil+Lines+Moradabad',
    opens_at: '10:00:00',
    closes_at: '18:00:00',
  }
}
