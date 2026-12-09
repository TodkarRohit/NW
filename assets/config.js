/**
 * Engineering Notes Hub - Shared Frontend Configuration
 * Single source of truth for public Supabase project URL, anon key, and backend API URL.
 * Never place service_role keys, JWT secrets, or admin credentials in this file.
 */
(function () {
    const SUPABASE_URL = 'https://qkasthiyysuussaxtkzi.supabase.co';
    const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFrYXN0aGl5eXN1dXNzYXh0a3ppIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODgzNjA2MDgsImV4cCI6MjEwMzkzNjYwOH0.Plte859APDo38ybU9vhCqxfHGpq4Idzxj7HCX5aXjvA';

    const isLocalHost = typeof window !== 'undefined' && window.location &&
        (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

    const API_BASE_URL = (typeof window !== 'undefined' && window.API_BASE_URL)
        ? window.API_BASE_URL
        : (isLocalHost ? 'http://localhost:5000' : 'https://nw-o9m7.onrender.com');

    if (typeof window !== 'undefined') {
        window.API_BASE_URL = API_BASE_URL;
        window.APP_CONFIG = Object.freeze({
            SUPABASE_URL,
            SUPABASE_ANON_KEY,
            API_BASE_URL
        });
    }

    function getApiUrl(endpoint) {
        if (!endpoint) return '';
        const cleanEndpoint = endpoint.startsWith('/') ? endpoint : '/' + endpoint;
        const base = (typeof window !== 'undefined' && window.API_BASE_URL) ? window.API_BASE_URL : API_BASE_URL;
        return base.replace(/\/$/, '') + cleanEndpoint;
    }

    function getSupabaseClient() {
        if (typeof window !== 'undefined' && window.supabaseClient) {
            return window.supabaseClient;
        }
        if (typeof window !== 'undefined' && typeof window.supabase !== 'undefined' && window.supabase.createClient) {
            try {
                window.supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
                return window.supabaseClient;
            } catch (e) {
                console.warn('Error initializing Supabase client:', e);
            }
        }
        return null;
    }

    if (typeof window !== 'undefined') {
        window.getApiUrl = getApiUrl;
        window.getSupabaseClient = getSupabaseClient;
        getSupabaseClient();
    }
})();
