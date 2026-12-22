(() => {
  const slider = document.querySelector('#example-contacts');
  const contactsOutput = document.querySelector('#contacts-value');
  const resultOutput = document.querySelector('#example-result');
  const outcomeLabel = document.querySelector('#example-outcome');
  const resultContainer = document.querySelector('.simulator-result');
  const currency = new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    maximumFractionDigits: 0
  });

  function updateExample() {
    const contacts = Number(slider.value);
    const result = Math.round(contacts * 6 * 0.1 * 300 - 6000);
    contactsOutput.value = String(contacts);
    resultOutput.value = currency.format(result);
    let outcome = 'break-even';
    let label = 'O projeto cobre os custos do período';
    if (result > 0) {
      outcome = 'profit';
      label = 'Lucro no período';
    } else if (result < 0) {
      outcome = 'loss';
      label = 'Prejuízo no período';
    }
    resultContainer.dataset.outcome = outcome;
    outcomeLabel.textContent = label;
    slider.setAttribute('aria-valuetext', contacts + ' contatos por mês');
  }

  slider.addEventListener('input', updateExample);
  updateExample();
})();
