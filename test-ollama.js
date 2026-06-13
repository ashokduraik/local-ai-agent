// test-ollama.js
try {
    const res = await fetch('http://localhost:11434/api/chat', {
        method: 'POST',
        body: JSON.stringify({
            model: 'qwen2.5:7b',
            messages: [{ role: 'user', content: 'Explain Docker in one sentence.' }],
            stream: false
        })
    });
    const data = await res.json();
    console.log(data?.message?.content || data);
    
} catch (error) {
    console.error('Error:', error);
}