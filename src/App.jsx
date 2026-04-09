import { useState, useEffect, useRef } from 'react'
import { db } from './firebase'
import { ref, onValue, set, update } from 'firebase/database'

// ── Data ──────────────────────────────────────────────────────────────────────
const DEFAULT_RESTAURANTS = [
  { id: 1, name: 'Le Voyage', cuisine: 'Französisch', mapsQuery: 'Le+Voyage+Mannheim' },
  { id: 2, name: 'Hanoi Pho', cuisine: 'Vietnamesisch', mapsQuery: 'Hanoi+Pho+Mannheim' },
  { id: 3, name: 'Café Vienna', cuisine: 'Café', mapsQuery: 'Café+Vienna+Mannheim' },
  { id: 4, name: "L'Osteria", cuisine: 'Italienisch', mapsQuery: "L'Osteria+Mannheim" },
  { id: 5, name: 'Enchilada', cuisine: 'Mexikanisch', mapsQuery: 'Enchilada+Mannheim' },
  { id: 6, name: 'Yoko Sushi', cuisine: 'Japanisch', mapsQuery: 'Yoko+Sushi+Mannheim' },
]

const TODAY = new Date().toISOString().slice(0, 10)

function getLocal(key, fallback) {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback } catch { return fallback }
}

// Scoring: higher = better candidate
function computeScore(restaurant, history) {
  const visits = history.filter(h => h.restaurantId === restaurant.id)
  if (visits.length === 0) return 100
  const lastVisit = new Date(visits[visits.length - 1].date)
  const daysAgo = Math.floor((Date.now() - lastVisit) / 86400000)
  const freqPenalty = visits.length * 5
  return Math.min(100, daysAgo * 10 - freqPenalty + Math.random() * 8)
}

// ── Main App ──────────────────────────────────────────────────────────────────
export default function App() {
  const [restaurants, setRestaurants] = useState(DEFAULT_RESTAURANTS)
  const [history, setHistory] = useState([])
  const [votes, setVotes] = useState({ date: TODAY, voters: {} })
  const [view, setView] = useState('vote')
  const [suggestion, setSuggestion] = useState(null)
  const [addingNew, setAddingNew] = useState(false)
  const [newName, setNewName] = useState('')
  const [newCuisine, setNewCuisine] = useState('')
  const [suggestions, setSuggestions] = useState([])
  const [showSuggestions, setShowSuggestions] = useState(false)
  const suggestionsRef = useRef(null)
  const [isAdmin, setIsAdmin] = useState(false)
  const [showAdminPin, setShowAdminPin] = useState(false)
  const [adminPin, setAdminPin] = useState('')
  const [nickname, setNickname] = useState(() => getLocal('lv_nickname', ''))
  const [nicknameInput, setNicknameInput] = useState('')
  const [loading, setLoading] = useState(true)

  // ── Firebase Realtime Listeners ──
  useEffect(() => {
    // Restaurants
    const unsubRestaurants = onValue(ref(db, 'restaurants'), snap => {
      if (snap.exists()) {
        const data = snap.val()
        setRestaurants(Array.isArray(data) ? data : Object.values(data))
      }
    })

    // Votes — reset if new day
    const unsubVotes = onValue(ref(db, 'votes'), snap => {
      if (snap.exists()) {
        const data = snap.val()
        if (data.date === TODAY) {
          setVotes({ date: TODAY, voters: data.voters || {} })
        } else {
          // New day → reset
          set(ref(db, 'votes'), { date: TODAY, voters: {} })
        }
      }
      setLoading(false)
    })

    // History
    const unsubHistory = onValue(ref(db, 'history'), snap => {
      if (snap.exists()) {
        const data = snap.val()
        setHistory(Array.isArray(data) ? data : Object.values(data))
      }
    })

    // Suggestion
    const unsubSuggestion = onValue(ref(db, 'suggestion'), snap => {
      if (snap.exists()) {
        const data = snap.val()
        if (data.date === TODAY) setSuggestion(data.id)
        else setSuggestion(null) // will be generated below
      }
    })

    return () => { unsubRestaurants(); unsubVotes(); unsubHistory(); unsubSuggestion() }
  }, [])

  // Generate daily suggestion (only if none exists for today)
  useEffect(() => {
    if (loading || suggestion !== null || restaurants.length === 0) return
    const scored = restaurants.map(r => ({ ...r, score: computeScore(r, history) }))
    scored.sort((a, b) => b.score - a.score)
    const top3 = scored.slice(0, 3)
    const pick = top3[Math.floor(Math.random() * top3.length)]
    setSuggestion(pick.id)
    set(ref(db, 'suggestion'), { date: TODAY, id: pick.id })
  }, [loading, suggestion, restaurants])

  // Seed restaurants on first run
  useEffect(() => {
    if (!loading) {
      onValue(ref(db, 'restaurants'), snap => {
        if (!snap.exists()) set(ref(db, 'restaurants'), DEFAULT_RESTAURANTS)
      }, { onlyOnce: true })
    }
  }, [loading])

  // ── Photon (OSM) autocomplete ──
  useEffect(() => {
    if (!newName.trim() || newName.trim().length < 2) { setSuggestions([]); return }
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `https://photon.komoot.io/api/?q=${encodeURIComponent(newName.trim())}&limit=10&lat=49.49&lon=8.47&lang=de`,
          { signal: controller.signal }
        )
        const data = await res.json()
        const foodTypes = ['restaurant', 'cafe', 'fast_food', 'bar', 'pub', 'food_court', 'ice_cream', 'biergarten']
        setSuggestions(
          data.features
            .filter(f => foodTypes.includes(f.properties.osm_value) && f.properties.name)
            .slice(0, 5)
            .map(f => ({
              name: f.properties.name,
              type: f.properties.osm_value,
              street: f.properties.street,
              city: f.properties.city || f.properties.town || '',
            }))
        )
        setShowSuggestions(true)
      } catch {}
    }, 300)
    return () => { clearTimeout(timer); controller.abort() }
  }, [newName])

  const osmTypeLabel = { restaurant: 'Restaurant', cafe: 'Café', fast_food: 'Schnellimbiss', bar: 'Bar', pub: 'Pub', biergarten: 'Biergarten', ice_cream: 'Eisdiele', food_court: 'Food Court' }

  function selectSuggestion(s) {
    setNewName(s.name)
    setNewCuisine(osmTypeLabel[s.type] || 'Restaurant')
    setSuggestions([])
    setShowSuggestions(false)
  }

  // ── Actions (all write to Firebase) ──
  function saveNickname() {
    const name = nicknameInput.trim()
    if (!name) return
    setNickname(name)
    localStorage.setItem('lv_nickname', JSON.stringify(name))
    setNicknameInput('')
  }

  function addRestaurant() {
    if (!newName.trim()) return
    const maxId = Math.max(...restaurants.map(r => r.id), 0)
    const mapsQuery = newName.trim().replace(/\s+/g, '+') + '+Mannheim'
    const updated = [...restaurants, { id: maxId + 1, name: newName.trim(), cuisine: newCuisine.trim() || 'Restaurant', mapsQuery }]
    set(ref(db, 'restaurants'), updated)
    setNewName('')
    setNewCuisine('')
    setAddingNew(false)
  }

  function castVote(restaurantId) {
    if (!nickname || votes.voters[nickname]) return
    update(ref(db, 'votes/voters'), { [nickname]: restaurantId })
  }

  function changeVote() {
    update(ref(db, 'votes/voters'), { [nickname]: null })
  }

  function finalizeLunch(winnerId) {
    const updated = [...history, { date: TODAY, restaurantId: winnerId }]
    set(ref(db, 'history'), updated)
    set(ref(db, 'votes'), { date: TODAY, voters: {} })
    set(ref(db, 'suggestion'), null)
  }

  function adminResetVotes() {
    set(ref(db, 'votes'), { date: TODAY, voters: {} })
  }

  function adminDeleteRestaurant(id) {
    const updated = restaurants.filter(r => r.id !== id)
    set(ref(db, 'restaurants'), updated)
    const newVoters = {}
    Object.entries(votes.voters).forEach(([name, rid]) => { if (rid !== id) newVoters[name] = rid })
    set(ref(db, 'votes'), { date: TODAY, voters: newVoters })
  }

  function checkAdminPin() {
    if (adminPin === '1234') {
      setIsAdmin(true)
      setShowAdminPin(false)
      setAdminPin('')
    } else {
      setAdminPin('')
    }
  }

  // ── Derived vote data ──
  const myVote = nickname ? votes.voters[nickname] : null
  const counts = {}
  Object.values(votes.voters).forEach(id => { counts[id] = (counts[id] || 0) + 1 })
  const totalVotes = Object.keys(votes.voters).length
  const voterNames = {}
  Object.entries(votes.voters).forEach(([name, id]) => { if (!voterNames[id]) voterNames[id] = []; voterNames[id].push(name) })

  const winner = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]
  const winnerRestaurant = winner ? restaurants.find(r => r.id === parseInt(winner[0])) : null
  const suggestedRestaurant = restaurants.find(r => r.id === suggestion)

  // ── Loading state ──
  if (loading) {
    return (
      <div style={{ minHeight: '100vh', background: 'var(--bg)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ textAlign: 'center' }}>
          <span style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--accent)', background: 'rgba(22,119,255,.1)', padding: '2px 8px', borderRadius: 4, letterSpacing: 2 }}>ADAGO</span>
          <div style={{ marginTop: 12, fontSize: 13, color: 'var(--text2)' }}>Laden…</div>
        </div>
      </div>
    )
  }

  // ── Nickname prompt ──
  if (!nickname) {
    return (
      <div style={{ minHeight: '100vh', background: 'var(--bg)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: 32, maxWidth: 360, width: '100%', textAlign: 'center' }}>
          <span style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--accent)', background: 'rgba(22,119,255,.1)', padding: '2px 8px', borderRadius: 4, letterSpacing: 2 }}>ADAGO</span>
          <h1 style={{ fontSize: 22, fontWeight: 700, marginTop: 12, marginBottom: 4, letterSpacing: -0.5 }}>Lunch Voter</h1>
          <p style={{ fontSize: 13, color: 'var(--text2)', marginBottom: 24 }}>Wie heißt du?</p>
          <input value={nicknameInput} onChange={e => setNicknameInput(e.target.value)} onKeyDown={e => e.key === 'Enter' && saveNickname()}
            placeholder="Dein Name" autoFocus
            style={{ width: '100%', background: 'var(--surface2)', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: 8, padding: '10px 14px', fontSize: 15, textAlign: 'center', marginBottom: 12 }} />
          <button onClick={saveNickname} style={{ width: '100%', background: 'var(--accent)', color: '#fff', fontWeight: 700, fontSize: 14, padding: '10px', borderRadius: 8 }}>
            Los geht's
          </button>
        </div>
      </div>
    )
  }

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)', display: 'flex', flexDirection: 'column' }}>
      {/* Header */}
      <header style={{ padding: '20px 24px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--accent)', background: 'rgba(22,119,255,.1)', padding: '2px 8px', borderRadius: 4, letterSpacing: 2 }}>ADAGO</span>
          </div>
          <h1 style={{ fontSize: 20, fontWeight: 700, marginTop: 4, letterSpacing: -0.5 }}>Lunch Voter</h1>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span onClick={() => { setNickname(''); localStorage.removeItem('lv_nickname') }} style={{ fontSize: 12, color: 'var(--accent)', cursor: 'pointer', fontWeight: 600 }} title="Name ändern">
            {nickname}
          </span>
          <span style={{ color: 'var(--border)' }}>|</span>
          <span style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--text2)' }}>
            {new Date().toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' })}
          </span>
          {isAdmin ? (
            <span onClick={() => setIsAdmin(false)} style={{ fontSize: 10, fontWeight: 600, color: 'var(--accent)', background: 'rgba(22,119,255,.1)', padding: '2px 8px', borderRadius: 4, cursor: 'pointer' }}>Admin</span>
          ) : showAdminPin ? (
            <div style={{ display: 'flex', gap: 4 }}>
              <input value={adminPin} onChange={e => setAdminPin(e.target.value)} onKeyDown={e => e.key === 'Enter' && checkAdminPin()} type="password" placeholder="PIN" autoFocus style={{ width: 60, background: 'var(--surface2)', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: 4, padding: '2px 6px', fontSize: 11 }} />
              <button onClick={checkAdminPin} style={{ fontSize: 11, color: 'var(--text2)', background: 'var(--surface2)', borderRadius: 4, padding: '2px 6px' }}>OK</button>
              <button onClick={() => { setShowAdminPin(false); setAdminPin('') }} style={{ fontSize: 11, color: 'var(--text3)', background: 'none', padding: '2px 4px' }}>x</button>
            </div>
          ) : (
            <span onClick={() => setShowAdminPin(true)} style={{ fontSize: 13, cursor: 'pointer', color: 'var(--text3)', lineHeight: 1 }} title="Admin">&#9881;</span>
          )}
        </div>
      </header>

      {/* Nav */}
      <nav style={{ display: 'flex', gap: 0, borderBottom: '1px solid var(--border)', padding: '0 24px' }}>
        {[['vote', 'Abstimmung'], ['suggestion', 'KI-Vorschlag'], ['history', 'Verlauf']].map(([key, label]) => (
          <button key={key} onClick={() => setView(key)} style={{
            background: 'none', color: view === key ? 'var(--accent)' : 'var(--text2)',
            fontSize: 13, fontWeight: 500, padding: '10px 16px', borderBottom: view === key ? '2px solid var(--accent)' : '2px solid transparent',
            transition: 'all .15s'
          }}>{label}</button>
        ))}
      </nav>

      <main style={{ flex: 1, padding: '24px', maxWidth: 600, width: '100%', margin: '0 auto' }}>

        {/* ── VOTE VIEW ── */}
        {view === 'vote' && (
          <div>
            {myVote && (
              <div style={{ background: 'rgba(74,222,128,.08)', border: '1px solid rgba(74,222,128,.2)', borderRadius: 'var(--radius)', padding: '12px 16px', marginBottom: 20, display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ color: 'var(--green)', fontSize: 14 }}>✓</span>
                <span style={{ fontSize: 13, color: 'var(--text2)', flex: 1 }}>{nickname}, du hast abgestimmt. Warte auf andere…</span>
                <button onClick={changeVote} style={{ fontSize: 12, color: 'var(--accent)', background: 'none', fontWeight: 600, padding: '2px 8px' }}>Ändern</button>
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {restaurants.map(r => {
                const voteCount = counts[r.id] || 0
                const pct = totalVotes > 0 ? Math.round((voteCount / totalVotes) * 100) : 0
                const isMyVote = myVote === r.id
                const isSuggested = r.id === suggestion
                const visitCount = history.filter(h => h.restaurantId === r.id).length
                const lastVisit = history.filter(h => h.restaurantId === r.id).pop()
                const voters = voterNames[r.id] || []

                return (
                  <div key={r.id} onClick={() => castVote(r.id)} style={{
                    background: isMyVote ? 'rgba(22,119,255,.06)' : 'var(--surface)',
                    border: isMyVote ? '1px solid rgba(22,119,255,.3)' : isSuggested ? '1px solid rgba(9,88,217,.3)' : '1px solid var(--border)',
                    borderRadius: 'var(--radius)', padding: '14px 16px', cursor: myVote ? 'default' : 'pointer',
                    transition: 'all .15s', position: 'relative', overflow: 'hidden'
                  }}>
                    {/* Progress bar */}
                    {totalVotes > 0 && (
                      <div style={{ position: 'absolute', bottom: 0, left: 0, height: 3, width: `${pct}%`, background: isMyVote ? 'var(--accent)' : 'var(--border)', borderRadius: '0 2px 0 0', transition: 'width .4s' }} />
                    )}

                    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
                      <div style={{ flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                          <span style={{ fontSize: 15, fontWeight: 600 }}>{r.name}</span>
                          {isSuggested && <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--accent2)', background: 'rgba(22,119,255,.1)', padding: '1px 6px', borderRadius: 4, letterSpacing: 1 }}>KI</span>}
                          {isMyVote && <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--accent)', background: 'rgba(22,119,255,.1)', padding: '1px 6px', borderRadius: 4 }}>Mein Vote</span>}
                        </div>
                        <div style={{ display: 'flex', gap: 12, fontSize: 12, color: 'var(--text2)' }}>
                          <span>{r.cuisine}</span>
                          {visitCount > 0 && <span>· {visitCount}× gewesen</span>}
                          {lastVisit && <span>· zuletzt {new Date(lastVisit.date).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })}</span>}
                        </div>
                        {voters.length > 0 && (
                          <div style={{ display: 'flex', gap: 4, marginTop: 6, flexWrap: 'wrap' }}>
                            {voters.map(name => (
                              <span key={name} style={{ fontSize: 11, color: name === nickname ? 'var(--accent)' : 'var(--text2)', background: name === nickname ? 'rgba(22,119,255,.08)' : 'var(--surface2)', padding: '1px 6px', borderRadius: 4 }}>{name}</span>
                            ))}
                          </div>
                        )}
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
                        {totalVotes > 0 && (
                          <span style={{ fontFamily: 'var(--mono)', fontSize: 13, fontWeight: 700, color: isMyVote ? 'var(--accent)' : 'var(--text)' }}>{pct}%</span>
                        )}
                        <a href={`https://www.google.com/maps/search/?api=1&query=${r.mapsQuery}`} target="_blank" rel="noopener noreferrer"
                          onClick={e => e.stopPropagation()}
                          style={{ fontSize: 11, color: 'var(--text3)', textDecoration: 'none', background: 'var(--surface2)', padding: '2px 6px', borderRadius: 4 }}>
                          Maps ↗
                        </a>
                        {isAdmin && (
                          <button onClick={e => { e.stopPropagation(); adminDeleteRestaurant(r.id) }}
                            style={{ fontSize: 11, color: 'var(--red)', background: 'rgba(239,68,68,.08)', padding: '2px 6px', borderRadius: 4 }}>
                            Löschen
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>

            {/* Finalize button */}
            {winnerRestaurant && (
              <div style={{ marginTop: 24, padding: 20, background: 'var(--surface)', borderRadius: 'var(--radius)', border: '1px solid var(--border)' }}>
                <div style={{ fontSize: 12, color: 'var(--text2)', marginBottom: 4 }}>Aktuell führt:</div>
                <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 12 }}>{winnerRestaurant.name}</div>
                <div style={{ display: 'flex', gap: 10 }}>
                  <button onClick={() => finalizeLunch(winnerRestaurant.id)} style={{
                    background: 'var(--accent)', color: '#fff', fontWeight: 700, fontSize: 13,
                    padding: '8px 20px', borderRadius: 8, flex: 1
                  }}>
                    ✓ Heute: {winnerRestaurant.name}
                  </button>
                  <a href={`https://www.google.com/maps/search/?api=1&query=${winnerRestaurant.mapsQuery}`} target="_blank" rel="noopener noreferrer"
                    style={{ background: 'var(--surface2)', color: 'var(--text)', fontWeight: 600, fontSize: 13, padding: '8px 16px', borderRadius: 8, textDecoration: 'none', border: '1px solid var(--border)' }}>
                    Maps ↗
                  </a>
                </div>
              </div>
            )}

            {/* Admin controls */}
            {isAdmin && totalVotes > 0 && (
              <div style={{ marginTop: 16, padding: '12px 16px', background: 'rgba(239,68,68,.06)', border: '1px solid rgba(239,68,68,.2)', borderRadius: 'var(--radius)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: 12, color: 'var(--text2)' }}>Admin: {totalVotes} Stimme{totalVotes !== 1 ? 'n' : ''} abgegeben</span>
                <button onClick={adminResetVotes} style={{ fontSize: 12, color: 'var(--red)', background: 'none', fontWeight: 600, padding: '4px 10px', border: '1px solid rgba(239,68,68,.3)', borderRadius: 6 }}>Alle Votes zurücksetzen</button>
              </div>
            )}

            {/* Add restaurant */}
            {!addingNew ? (
              <button onClick={() => setAddingNew(true)} style={{ marginTop: 16, width: '100%', background: 'none', border: '1px dashed var(--border)', color: 'var(--text3)', fontSize: 13, padding: '10px', borderRadius: 'var(--radius)' }}>
                + Restaurant hinzufügen
              </button>
            ) : (
              <div style={{ marginTop: 16, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: 16 }}>
                <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 12 }}>Neues Restaurant</div>
                <div style={{ position: 'relative' }} ref={suggestionsRef}>
                  <input value={newName} onChange={e => setNewName(e.target.value)} onFocus={() => suggestions.length > 0 && setShowSuggestions(true)} onBlur={() => setTimeout(() => setShowSuggestions(false), 200)} placeholder="Restaurant suchen…" autoComplete="off" style={{ width: '100%', background: 'var(--surface2)', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: 6, padding: '8px 12px', fontSize: 13, marginBottom: showSuggestions && suggestions.length > 0 ? 0 : 8 }} />
                  {showSuggestions && suggestions.length > 0 && (
                    <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, background: 'var(--bg)', border: '1px solid var(--border)', borderTop: 'none', borderRadius: '0 0 6px 6px', zIndex: 10, boxShadow: '0 4px 12px rgba(0,0,0,.1)', marginBottom: 8 }}>
                      {suggestions.map((s, i) => (
                        <div key={i} onClick={() => selectSuggestion(s)} style={{ padding: '8px 12px', cursor: 'pointer', borderBottom: i < suggestions.length - 1 ? '1px solid var(--border)' : 'none', transition: 'background .1s' }}
                          onMouseEnter={e => e.currentTarget.style.background = 'var(--surface)'} onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                          <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text)' }}>{s.name}</div>
                          <div style={{ fontSize: 11, color: 'var(--text3)' }}>{osmTypeLabel[s.type] || s.type}{s.street ? ` · ${s.street}` : ''}{s.city ? ` · ${s.city}` : ''}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <input value={newCuisine} onChange={e => setNewCuisine(e.target.value)} placeholder="Küche (z.B. Deutsch, Asiatisch)" style={{ width: '100%', background: 'var(--surface2)', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: 6, padding: '8px 12px', fontSize: 13, marginBottom: 12, marginTop: showSuggestions && suggestions.length > 0 ? 8 : 0 }} />
                <div style={{ display: 'flex', gap: 8 }}>
                  <button onClick={() => setAddingNew(false)} style={{ flex: 1, background: 'none', border: '1px solid var(--border)', color: 'var(--text2)', borderRadius: 6, padding: '8px', fontSize: 13 }}>Abbrechen</button>
                  <button onClick={addRestaurant} style={{ flex: 1, background: 'var(--accent)', color: '#fff', fontWeight: 700, borderRadius: 6, padding: '8px', fontSize: 13 }}>Hinzufügen</button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── SUGGESTION VIEW ── */}
        {view === 'suggestion' && suggestedRestaurant && (
          <div>
            <div style={{ marginBottom: 24 }}>
              <div style={{ fontSize: 12, fontFamily: 'var(--mono)', color: 'var(--text3)', letterSpacing: 1, marginBottom: 8 }}>HEUTE EMPFOHLEN</div>
              <div style={{ background: 'var(--surface)', border: '1px solid rgba(9,88,217,.3)', borderRadius: 'var(--radius)', padding: 24 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
                  <div>
                    <h2 style={{ fontSize: 22, fontWeight: 700, letterSpacing: -0.5 }}>{suggestedRestaurant.name}</h2>
                    <div style={{ color: 'var(--text2)', fontSize: 13, marginTop: 4 }}>{suggestedRestaurant.cuisine}</div>
                  </div>
                  <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--accent2)', background: 'rgba(22,119,255,.1)', padding: '4px 10px', borderRadius: 6, letterSpacing: 1 }}>KI PICK</span>
                </div>

                <div style={{ background: 'var(--surface2)', borderRadius: 8, padding: '12px 14px', marginBottom: 16 }}>
                  <div style={{ fontSize: 11, fontFamily: 'var(--mono)', color: 'var(--text3)', marginBottom: 8, letterSpacing: 1 }}>SCORING FAKTOREN</div>
                  {[
                    ['Tage seit letztem Besuch', (() => { const v = history.filter(h => h.restaurantId === suggestedRestaurant.id); if (!v.length) return '∞'; return Math.floor((Date.now() - new Date(v[v.length-1].date)) / 86400000) + ' Tage' })(), true],
                    ['Gesamtbesuche', history.filter(h => h.restaurantId === suggestedRestaurant.id).length, false],
                    ['Priorität', history.filter(h => h.restaurantId === suggestedRestaurant.id).length === 0 ? 'Noch nicht gewesen ✓' : 'Rotation fällig', true],
                  ].map(([label, val, positive]) => (
                    <div key={label} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '3px 0' }}>
                      <span style={{ color: 'var(--text2)' }}>{label}</span>
                      <span style={{ color: positive ? 'var(--green)' : 'var(--text)', fontFamily: 'var(--mono)' }}>{String(val)}</span>
                    </div>
                  ))}
                </div>

                <div style={{ display: 'flex', gap: 10 }}>
                  <button onClick={() => { setView('vote'); castVote(suggestedRestaurant.id) }} style={{ flex: 1, background: 'var(--accent2)', color: '#fff', fontWeight: 700, fontSize: 13, padding: '10px', borderRadius: 8 }}>
                    Für diesen Vote ↗
                  </button>
                  <a href={`https://www.google.com/maps/search/?api=1&query=${suggestedRestaurant.mapsQuery}`} target="_blank" rel="noopener noreferrer"
                    style={{ background: 'var(--surface2)', color: 'var(--text)', fontWeight: 600, fontSize: 13, padding: '10px 14px', borderRadius: 8, textDecoration: 'none', border: '1px solid var(--border)', display: 'flex', alignItems: 'center' }}>
                    Maps ↗
                  </a>
                </div>
              </div>
            </div>

            <div style={{ fontSize: 12, fontFamily: 'var(--mono)', color: 'var(--text3)', letterSpacing: 1, marginBottom: 12 }}>ROTATION RANKING</div>
            {restaurants.map((r, i) => {
              const score = computeScore(r, history)
              const visits = history.filter(h => h.restaurantId === r.id).length
              return (
                <div key={r.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
                  <span style={{ fontFamily: 'var(--mono)', fontSize: 12, color: 'var(--text3)', width: 16 }}>{i+1}</span>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 13, fontWeight: 500 }}>{r.name}</div>
                    <div style={{ fontSize: 11, color: 'var(--text3)' }}>{visits === 0 ? 'noch nie' : `${visits}× gewesen`}</div>
                  </div>
                  <div style={{ width: 80, height: 4, background: 'var(--surface2)', borderRadius: 2 }}>
                    <div style={{ height: '100%', width: `${Math.min(100, score)}%`, background: r.id === suggestion ? 'var(--accent2)' : 'var(--text3)', borderRadius: 2 }} />
                  </div>
                  <span style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--text2)', width: 30, textAlign: 'right' }}>{Math.round(score)}</span>
                </div>
              )
            })}
          </div>
        )}

        {/* ── HISTORY VIEW ── */}
        {view === 'history' && (
          <div>
            <div style={{ fontSize: 12, fontFamily: 'var(--mono)', color: 'var(--text3)', letterSpacing: 1, marginBottom: 16 }}>VERLAUF ({history.length} Einträge)</div>
            {history.length === 0 && (
              <div style={{ textAlign: 'center', color: 'var(--text3)', padding: '40px 0', fontSize: 13 }}>Noch kein Verlauf. Stimmt ab und bestätigt euren Lunch!</div>
            )}
            {[...history].reverse().map((entry, i) => {
              const r = restaurants.find(x => x.id === entry.restaurantId)
              if (!r) return null
              return (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '12px 0', borderBottom: '1px solid var(--border)' }}>
                  <div style={{ width: 40, height: 40, borderRadius: 8, background: 'var(--surface)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18 }}>
                    {r.cuisine === 'Französisch' ? '🥐' : r.cuisine === 'Vietnamesisch' ? '🍜' : r.cuisine === 'Japanisch' ? '🍱' : r.cuisine === 'Italienisch' ? '🍕' : r.cuisine === 'Mexikanisch' ? '🌮' : r.cuisine === 'Café' ? '☕' : '🍽️'}
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 14, fontWeight: 600 }}>{r.name}</div>
                    <div style={{ fontSize: 12, color: 'var(--text2)' }}>{r.cuisine}</div>
                  </div>
                  <span style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--text3)' }}>
                    {new Date(entry.date).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' })}
                  </span>
                </div>
              )
            })}

            {history.length > 0 && (
              <div style={{ marginTop: 24 }}>
                <div style={{ fontSize: 12, fontFamily: 'var(--mono)', color: 'var(--text3)', letterSpacing: 1, marginBottom: 12 }}>TOP RESTAURANTS</div>
                {restaurants.map(r => {
                  const count = history.filter(h => h.restaurantId === r.id).length
                  const max = Math.max(...restaurants.map(x => history.filter(h => h.restaurantId === x.id).length), 1)
                  return (
                    <div key={r.id} style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                      <span style={{ fontSize: 12, width: 150, color: 'var(--text2)' }}>{r.name}</span>
                      <div style={{ flex: 1, height: 6, background: 'var(--surface2)', borderRadius: 3 }}>
                        <div style={{ height: '100%', width: `${(count / max) * 100}%`, background: 'var(--accent)', borderRadius: 3, transition: 'width .3s' }} />
                      </div>
                      <span style={{ fontFamily: 'var(--mono)', fontSize: 11, width: 20, textAlign: 'right', color: 'var(--text2)' }}>{count}</span>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}

      </main>
    </div>
  )
}
