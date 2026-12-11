const form = document.getElementById('waitlist-form');
const status = document.getElementById('waitlist-challenge-status');

if (form instanceof HTMLFormElement && status) {
	form.addEventListener('submit', (event) => {
		if (new FormData(form).get('cf-turnstile-response')) return;
		event.preventDefault();
		status.textContent = 'Complete the security check and try again.';
	});
}
