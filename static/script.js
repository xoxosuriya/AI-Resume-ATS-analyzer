/* =========================================
   VIEW SWITCHING
   ========================================= */
function showView(viewId) {
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    document.getElementById(viewId).classList.add('active');
    // Reset outputs when switching
    document.getElementById('output').innerHTML = '';
    document.getElementById('bulkOutput').innerHTML = '';
}

/* =========================================
   SINGLE STUDENT PREDICTION
   ========================================= */
async function predict() {
    const age             = parseFloat(document.getElementById('age').value);
    const admission_grade = parseFloat(document.getElementById('admission_grade').value);
    const sem1_passed     = parseFloat(document.getElementById('sem1_passed').value);
    const sem2_passed     = parseFloat(document.getElementById('sem2_passed').value);
    const debtor          = parseInt(document.getElementById('debtor').value);

    if ([age, admission_grade, sem1_passed, sem2_passed, debtor].some(v => isNaN(v))) {
        document.getElementById('output').innerHTML =
            '<div class="error-msg">Please fill in all fields before predicting.</div>';
        return;
    }

    const btn = document.getElementById('predictBtn');
    btn.classList.add('loading');
    btn.disabled = true;
    document.getElementById('output').innerHTML = '';

    try {
        const res = await fetch('/predict', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ age, admission_grade, sem1_passed, sem2_passed, debtor })
        });

        if (!res.ok) throw new Error('Server error');
        const data = await res.json();

        const isGrad = data.result === 'Graduate';

        let score;
        if (isGrad) {
            score = 70 + Math.min(20,
                (sem1_passed >= 5 ? 5 : 0) +
                (sem2_passed >= 5 ? 5 : 0) +
                (admission_grade >= 140 ? 5 : 0) +
                (debtor === 0 ? 5 : 0));
        } else {
            score = 30 + Math.min(20,
                (sem1_passed < 3 ? 5 : 0) +
                (sem2_passed < 3 ? 5 : 0) +
                (admission_grade < 120 ? 5 : 0) +
                (debtor === 1 ? 5 : 0));
        }

        const reasons = [];
        if (sem1_passed >= 5) reasons.push('The student passed multiple subjects in the first semester.');
        else if (sem1_passed >= 3) reasons.push('The student passed a moderate number of subjects in the first semester.');
        else reasons.push('The student passed very few subjects in the first semester, indicating academic difficulty.');

        if (sem2_passed >= 5) reasons.push('The student passed multiple subjects in the second semester.');
        else if (sem2_passed >= 3) reasons.push('The student passed a moderate number of subjects in the second semester.');
        else reasons.push('The student passed very few subjects in the second semester, raising concern.');

        if (admission_grade >= 140) reasons.push('The student has a strong admission grade, which correlates with higher success rates.');
        else if (admission_grade >= 120) reasons.push('The student has an average admission grade.');
        else reasons.push('The student has a below-average admission grade, which may reduce success probability.');

        if (debtor === 0) reasons.push('The student has no financial dues, reducing dropout risk.');
        else reasons.push('The student has pending financial dues, which may affect continuation.');

        if (age > 25) reasons.push('The student enrolled at a mature age, which can influence completion timelines.');

        const cls    = isGrad ? 'graduate' : 'dropout';
        const icon   = isGrad ? '\u{1F393}' : '\u26A0\uFE0F';
        const title  = isGrad ? 'High Success Probability' : 'Dropout Risk Detected';
        const msg    = isGrad ? 'Student is likely to Graduate' : 'Student may be at risk of dropping out';
        const intro  = isGrad
            ? 'The student is predicted as <strong>Graduate</strong> because:'
            : 'The student is predicted as <strong>Dropout</strong> because:';
        const barCls = isGrad ? 'green' : 'red';

        document.getElementById('output').innerHTML = `
            <div class="divider"></div>
            <div class="result-wrapper">
                <div class="result-card ${cls}">
                    <div class="result-icon">${icon}</div>
                    <div class="result-title">${title}</div>
                    <div class="result-msg">${msg}</div>
                </div>
                <div class="prob-section">
                    <div class="prob-header">
                        <span class="prob-label">Success Score</span>
                        <span class="prob-value ${barCls}" id="probVal">${isGrad ? score : 100 - score}%</span>
                    </div>
                    <div class="prob-track">
                        <div class="prob-fill ${barCls}" id="probFill"></div>
                    </div>
                </div>
                <div class="explain-box">
                    <div class="explain-heading">\u{1F50D} Why this prediction?</div>
                    <p class="explain-intro">${intro}</p>
                    <ol class="explain-list">
                        ${reasons.map((r, i) => `
                            <li class="explain-item">
                                <span class="explain-num">${i + 1}</span>
                                <span>${r}</span>
                            </li>
                        `).join('')}
                    </ol>
                </div>
            </div>
        `;

        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                const fill = document.getElementById('probFill');
                if (fill) fill.style.width = (isGrad ? score : 100 - score) + '%';
            });
        });

    } catch (err) {
        document.getElementById('output').innerHTML =
            '<div class="error-msg">Could not reach the prediction server. Ensure the API is running on port 8000.</div>';
    } finally {
        btn.classList.remove('loading');
        btn.disabled = false;
    }
}

/* submit on Enter */
document.getElementById('form').addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); predict(); }
});

/* =========================================
   BULK UPLOAD
   ========================================= */
const uploadZone  = document.getElementById('uploadZone');
const fileInput   = document.getElementById('fileInput');
const fileNameEl  = document.getElementById('fileName');
const bulkBtn     = document.getElementById('bulkBtn');

uploadZone.addEventListener('click', () => fileInput.click());

uploadZone.addEventListener('dragover', e => {
    e.preventDefault();
    uploadZone.classList.add('dragover');
});
uploadZone.addEventListener('dragleave', () => uploadZone.classList.remove('dragover'));
uploadZone.addEventListener('drop', e => {
    e.preventDefault();
    uploadZone.classList.remove('dragover');
    if (e.dataTransfer.files.length) {
        fileInput.files = e.dataTransfer.files;
        handleFileSelect();
    }
});
fileInput.addEventListener('change', handleFileSelect);

function handleFileSelect() {
    const file = fileInput.files[0];
    if (file) {
        fileNameEl.textContent = '\u{1F4CE} ' + file.name;
        fileNameEl.classList.add('visible');
        bulkBtn.disabled = false;
    }
}

async function predictBulk() {
    const file = fileInput.files[0];
    if (!file) return;

    bulkBtn.classList.add('loading');
    bulkBtn.disabled = true;
    document.getElementById('bulkOutput').innerHTML = '';

    const formData = new FormData();
    formData.append('file', file);

    try {
        const res = await fetch('/predict-bulk', { method: 'POST', body: formData });

        if (!res.ok) {
            const err = await res.json();
            throw new Error(err.detail || 'Server error');
        }

        const data = await res.json();
        let html = '';

        // Summary stats
        html += `
            <div class="divider"></div>
            <div class="results-summary">
                <div class="summary-stat stat-total">
                    <div class="stat-value">${data.total}</div>
                    <div class="stat-label">Total Students</div>
                </div>
                <div class="summary-stat stat-dropout">
                    <div class="stat-value">${data.dropout_count}</div>
                    <div class="stat-label">At Risk</div>
                </div>
                <div class="summary-stat stat-safe">
                    <div class="stat-value">${data.graduate_count}</div>
                    <div class="stat-label">Safe</div>
                </div>
            </div>
        `;

        if (data.dropout_count === 0) {
            html += `
                <div class="all-safe">
                    <span class="safe-icon">\u{1F389}</span>
                    <div class="safe-title">All Students Are Safe!</div>
                    <div class="safe-msg">No students were predicted to be at risk of dropping out.</div>
                </div>
            `;
        } else {
            html += '<div class="dropout-list">';
            data.dropouts.forEach(s => {
                html += `
                    <div class="dropout-card">
                        <div class="dropout-card-header">
                            <div class="dropout-name">\u26A0\uFE0F ${s.name}</div>
                            <div class="dropout-row-badge">Row ${s.row}</div>
                        </div>
                        <div class="dropout-stats">
                            <span class="dropout-stat-chip">Age: ${s.age}</span>
                            <span class="dropout-stat-chip">Grade: ${s.admission_grade}</span>
                            <span class="dropout-stat-chip">Sem1: ${s.sem1_passed}</span>
                            <span class="dropout-stat-chip">Sem2: ${s.sem2_passed}</span>
                            <span class="dropout-stat-chip">Debtor: ${s.debtor ? 'Yes' : 'No'}</span>
                        </div>
                        <ul class="dropout-reasons">
                            ${s.reasons.map((r, i) => `
                                <li class="dropout-reason">
                                    <span class="reason-bullet">${i + 1}</span>
                                    <span>${r}</span>
                                </li>
                            `).join('')}
                        </ul>
                    </div>
                `;
            });
            html += '</div>';
        }

        document.getElementById('bulkOutput').innerHTML = html;

    } catch (err) {
        document.getElementById('bulkOutput').innerHTML =
            `<div class="error-msg">${err.message}</div>`;
    } finally {
        bulkBtn.classList.remove('loading');
        bulkBtn.disabled = false;
    }
}
