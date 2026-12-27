"use client";

export default function Navbar({
  user,
  city = "Patna, IN",
  searchQuery = "",
  onSearchChange,
  onSearchSubmit,
  cartCount = 0,
  onOpenAuth,
  onOpenDashboard,
  onOpenCart,
  onOpenLocation,
}) {
  const initial = (user?.name || user?.email || "U").slice(0, 1).toUpperCase();

  return (
    <header className="sticky top-0 z-40 w-full border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-20 w-full max-w-[1440px] items-center justify-between gap-5 px-4 sm:h-[88px] sm:px-6 lg:px-8">
        {/* Left-shifted Logo + City */}
        <div className="flex shrink-0 items-center gap-3.5 sm:gap-4">
          <a
            href="#top"
            className="flex items-center gap-3 text-2xl font-black tracking-tight text-slate-950 sm:text-3xl"
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-orange-600 text-xl font-black text-white shadow-sm sm:h-12 sm:w-12">
              T
            </span>
            <span>Twiggy</span>
          </a>

          <button
            type="button"
            onClick={onOpenLocation}
            className="hidden items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-4 py-2 text-sm font-bold text-slate-800 transition hover:bg-slate-100 sm:inline-flex"
          >
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" />
            <span>{city}</span>
          </button>
        </div>

        {/* Center Search Bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSearchSubmit?.(searchQuery);
          }}
          className="hidden flex-1 items-center gap-3 rounded-full border border-slate-300 bg-slate-50 px-5 py-2.5 transition focus-within:border-orange-600 focus-within:bg-white md:flex md:max-w-xl"
        >
          <span className="text-base text-slate-500">🔍</span>
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange?.(e.target.value)}
            placeholder="Search restaurants or dishes..."
            className="w-full bg-transparent text-base font-semibold text-slate-950 placeholder:text-slate-500 outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange?.("")}
              className="rounded-full px-2.5 py-0.5 text-sm font-bold text-slate-600 hover:bg-slate-200"
            >
              ✕
            </button>
          )}
        </form>

        {/* Right Controls */}
        <nav className="flex shrink-0 items-center gap-3 sm:gap-4">
          <a
            href="#restaurants"
            className="hidden rounded-xl px-3.5 py-2.5 text-base font-bold text-slate-800 transition hover:bg-slate-100 lg:inline-flex"
          >
            Offers
          </a>

          <button
            type="button"
            onClick={onOpenCart}
            className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-base font-bold text-slate-950 shadow-xs transition hover:bg-slate-50"
          >
            <span>Cart</span>
            <span className="rounded-full bg-emerald-600 px-2.5 py-0.5 text-sm font-extrabold text-white">
              {cartCount}
            </span>
          </button>

          {user ? (
            <button
              type="button"
              onClick={onOpenDashboard}
              className="flex items-center gap-2.5 rounded-full border border-slate-200 bg-slate-50 py-1.5 pl-1.5 pr-4 transition hover:bg-slate-100"
            >
              {user.avatar ? (
                <img
                  src={user.avatar}
                  alt={user.name || "User"}
                  referrerPolicy="no-referrer"
                  className="h-10 w-10 rounded-full object-cover"
                />
              ) : (
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-950 text-base font-extrabold text-white">
                  {initial}
                </span>
              )}
              <span className="hidden text-base font-bold text-slate-950 sm:inline">
                Dashboard
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="rounded-full bg-orange-600 px-6 py-2.5 text-base font-bold text-white transition hover:bg-orange-700"
            >
              Sign in
            </button>
          )}
        </nav>
      </div>
    </header>
  );
}
